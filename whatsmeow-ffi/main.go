package main

/*
#include <stdlib.h>
typedef void (*EventCallback)(const char* json_str);
static inline void invoke_callback(EventCallback cb, const char* json_str) {
    if (cb != NULL) {
        cb(json_str);
    }
}
*/
import "C"

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"sync"
	"time"
	"unsafe"

	_ "github.com/mattn/go-sqlite3"
	"go.mau.fi/whatsmeow"
	waBinary "go.mau.fi/whatsmeow/binary"
	"go.mau.fi/whatsmeow/proto/waCommon"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	waLog "go.mau.fi/whatsmeow/util/log"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
)

var (
	client    *whatsmeow.Client
	eventCb   C.EventCallback
	cbMu      sync.RWMutex
	sentIDs   = make(map[string]bool)
	sentIDsMu sync.Mutex
)

func markSent(id string) {
	if id == "" {
		return
	}
	sentIDsMu.Lock()
	sentIDs[id] = true
	if len(sentIDs) > 500 {
		for k := range sentIDs {
			delete(sentIDs, k)
			if len(sentIDs) <= 250 {
				break
			}
		}
	}
	sentIDsMu.Unlock()
}

func isBotSent(id string) bool {
	sentIDsMu.Lock()
	defer sentIDsMu.Unlock()
	return sentIDs[id]
}

func emitEvent(payload map[string]interface{}) {
	cbMu.RLock()
	cb := eventCb
	cbMu.RUnlock()
	if cb == nil {
		return
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return
	}
	cStr := C.CString(string(raw))
	defer C.free(unsafe.Pointer(cStr))
	C.invoke_callback(cb, cStr)
}

func parseJID(raw string) types.JID {
	s := strings.TrimSpace(raw)
	if !strings.Contains(s, "@") {
		digits := strings.Map(func(r rune) rune {
			if r >= '0' && r <= '9' {
				return r
			}
			return -1
		}, s)
		if strings.HasPrefix(digits, "08") {
			digits = "62" + digits[1:]
		}
		s = digits + "@s.whatsapp.net"
	}
	jid, _ := types.ParseJID(s)
	return jid
}

func unwrapMessage(m *waE2E.Message) *waE2E.Message {
	cur := m
	for i := 0; i < 4 && cur != nil; i++ {
		if cur.GetEphemeralMessage() != nil && cur.GetEphemeralMessage().GetMessage() != nil {
			cur = cur.GetEphemeralMessage().GetMessage()
			continue
		}
		if cur.GetViewOnceMessage() != nil && cur.GetViewOnceMessage().GetMessage() != nil {
			cur = cur.GetViewOnceMessage().GetMessage()
			continue
		}
		if cur.GetViewOnceMessageV2() != nil && cur.GetViewOnceMessageV2().GetMessage() != nil {
			cur = cur.GetViewOnceMessageV2().GetMessage()
			continue
		}
		if cur.GetViewOnceMessageV2Extension() != nil && cur.GetViewOnceMessageV2Extension().GetMessage() != nil {
			cur = cur.GetViewOnceMessageV2Extension().GetMessage()
			continue
		}
		if cur.GetDocumentWithCaptionMessage() != nil && cur.GetDocumentWithCaptionMessage().GetMessage() != nil {
			cur = cur.GetDocumentWithCaptionMessage().GetMessage()
			continue
		}
		break
	}
	return cur
}

func extractText(m *waE2E.Message) string {
	u := unwrapMessage(m)
	if u == nil {
		return ""
	}
	if ir := u.GetInteractiveResponseMessage(); ir != nil {
		if nf := ir.GetNativeFlowResponseMessage(); nf != nil && nf.GetParamsJSON() != "" {
			var parsed map[string]interface{}
			if err := json.Unmarshal([]byte(nf.GetParamsJSON()), &parsed); err == nil {
				if idStr, ok := parsed["id"].(string); ok && idStr != "" {
					return idStr
				}
			}
		}
		if ir.GetBody() != nil && ir.GetBody().GetText() != "" {
			return ir.GetBody().GetText()
		}
	}
	if u.GetConversation() != "" {
		return u.GetConversation()
	}
	if ext := u.GetExtendedTextMessage(); ext != nil && ext.GetText() != "" {
		return ext.GetText()
	}
	if img := u.GetImageMessage(); img != nil && img.GetCaption() != "" {
		return img.GetCaption()
	}
	if vid := u.GetVideoMessage(); vid != nil && vid.GetCaption() != "" {
		return vid.GetCaption()
	}
	if doc := u.GetDocumentMessage(); doc != nil && doc.GetCaption() != "" {
		return doc.GetCaption()
	}
	return ""
}

func extractMediaPayload(ctx context.Context, m *waE2E.Message) map[string]interface{} {
	u := unwrapMessage(m)
	if u == nil {
		return nil
	}

	targets := []*waE2E.Message{u}
	if ext := u.GetExtendedTextMessage(); ext != nil && ext.GetContextInfo() != nil && ext.GetContextInfo().GetQuotedMessage() != nil {
		targets = append(targets, unwrapMessage(ext.GetContextInfo().GetQuotedMessage()))
	}

	const maxBytes = 25 * 1024 * 1024
	for _, msg := range targets {
		if msg == nil {
			continue
		}
		if img := msg.GetImageMessage(); img != nil {
			if img.GetFileLength() > maxBytes {
				return map[string]interface{}{"type": "image", "tooLarge": true}
			}
			data, err := client.Download(ctx, img)
			if err == nil && len(data) > 0 {
				return map[string]interface{}{
					"type":     "image",
					"mimetype": img.GetMimetype(),
					"base64":   base64.StdEncoding.EncodeToString(data),
				}
			}
		}
		if vid := msg.GetVideoMessage(); vid != nil {
			if vid.GetFileLength() > maxBytes {
				return map[string]interface{}{"type": "video", "tooLarge": true}
			}
			data, err := client.Download(ctx, vid)
			if err == nil && len(data) > 0 {
				return map[string]interface{}{
					"type":     "video",
					"mimetype": vid.GetMimetype(),
					"base64":   base64.StdEncoding.EncodeToString(data),
				}
			}
		}
		if aud := msg.GetAudioMessage(); aud != nil {
			if aud.GetFileLength() > maxBytes {
				return map[string]interface{}{"type": "audio", "tooLarge": true}
			}
			data, err := client.Download(ctx, aud)
			if err == nil && len(data) > 0 {
				return map[string]interface{}{
					"type":     "audio",
					"mimetype": aud.GetMimetype(),
					"base64":   base64.StdEncoding.EncodeToString(data),
				}
			}
		}
		if stk := msg.GetStickerMessage(); stk != nil {
			if stk.GetFileLength() > maxBytes {
				return map[string]interface{}{"type": "sticker", "tooLarge": true}
			}
			data, err := client.Download(ctx, stk)
			if err == nil && len(data) > 0 {
				return map[string]interface{}{
					"type":     "sticker",
					"mimetype": stk.GetMimetype(),
					"base64":   base64.StdEncoding.EncodeToString(data),
				}
			}
		}
	}
	return nil
}

func getBotIdentities() (string, string, map[string]bool) {
	botJid := ""
	botLid := ""
	users := make(map[string]bool)
	if client != nil && client.Store != nil {
		if client.Store.ID != nil {
			botJid = client.Store.ID.ToNonAD().String()
			if client.Store.ID.User != "" {
				users[client.Store.ID.User] = true
			}
		}
		if client.Store.LID.User != "" {
			botLid = client.Store.LID.ToNonAD().String()
			users[client.Store.LID.User] = true
		}
	}
	return botJid, botLid, users
}

func getGroupMeta(ctx context.Context, chatJID types.JID, senderJID types.JID, senderAltJID types.JID) (bool, bool, []string, []map[string]interface{}) {
	info, err := client.GetGroupInfo(ctx, chatJID)
	if err != nil || info == nil {
		return false, false, []string{}, []map[string]interface{}{}
	}
	_, _, botUsers := getBotIdentities()

	senderUsers := make(map[string]bool)
	if senderJID.User != "" {
		senderUsers[senderJID.User] = true
	}
	if senderAltJID.User != "" {
		senderUsers[senderAltJID.User] = true
	}

	isAdmin := false
	isBotAdmin := false
	adminIds := make([]string, 0)
	participants := make([]map[string]interface{}, 0, len(info.Participants))

	for _, p := range info.Participants {
		admRole := ""
		if p.IsSuperAdmin {
			admRole = "superadmin"
		} else if p.IsAdmin {
			admRole = "admin"
		}
		isAdm := admRole != ""

		pJidStr := ""
		if p.JID.User != "" {
			pJidStr = p.JID.ToNonAD().String()
		}
		pLidStr := ""
		if p.LID.User != "" {
			pLidStr = p.LID.ToNonAD().String()
		}
		pNumStr := ""
		if p.PhoneNumber.User != "" {
			pNumStr = p.PhoneNumber.ToNonAD().String()
		}

		primaryID := pJidStr
		if primaryID == "" {
			primaryID = pLidStr
		}

		pUsers := []string{p.JID.User, p.LID.User, p.PhoneNumber.User}
		for _, u := range pUsers {
			if u == "" {
				continue
			}
			if isAdm && senderUsers[u] {
				isAdmin = true
			}
			if isAdm && botUsers[u] {
				isBotAdmin = true
			}
		}

		if isAdm {
			for _, idStr := range []string{pJidStr, pLidStr, pNumStr} {
				if idStr != "" {
					adminIds = append(adminIds, idStr)
				}
			}
		}

		var admVal interface{} = nil
		if isAdm {
			admVal = admRole
		}
		participants = append(participants, map[string]interface{}{
			"id":          primaryID,
			"jid":         pJidStr,
			"lid":         pLidStr,
			"phoneNumber": pNumStr,
			"admin":       admVal,
			"isAdmin":     isAdm,
		})
	}
	return isAdmin, isBotAdmin, adminIds, participants
}

func handleWAEvent(evt interface{}) {
	ctx := context.Background()
	switch v := evt.(type) {
	case *events.Connected:
		fmt.Println("[WHATSMEOW-FFI] Terhubung ke WhatsApp!")
	case *events.Message:
		if v.Info.Chat.Server == "broadcast" || isBotSent(v.Info.ID) {
			return
		}
		text := strings.TrimSpace(extractText(v.Message))
		media := extractMediaPayload(ctx, v.Message)
		if text == "" && media == nil {
			return
		}
		botJid, botLid, _ := getBotIdentities()
		isGroup := v.Info.Chat.Server == "g.us"
		isAdmin := false
		isBotAdmin := false
		adminIds := []string{}
		participants := []map[string]interface{}{}
		if isGroup {
			isAdmin, isBotAdmin, adminIds, participants = getGroupMeta(ctx, v.Info.Chat, v.Info.Sender, v.Info.SenderAlt)
		}
		pushName := v.Info.PushName
		if pushName == "" {
			pushName = "User"
		}
		senderStr := v.Info.Sender.ToNonAD().String()
		senderAltStr := ""
		if v.Info.SenderAlt.User != "" {
			senderAltStr = v.Info.SenderAlt.ToNonAD().String()
		}
		emitEvent(map[string]interface{}{
			"event":        "message",
			"chat":         v.Info.Chat.String(),
			"sender":       senderStr,
			"senderAlt":    senderAltStr,
			"botJid":       botJid,
			"botLid":       botLid,
			"pushName":     pushName,
			"fromMe":       v.Info.IsFromMe,
			"id":           v.Info.ID,
			"text":         text,
			"media":        media,
			"isGroup":      isGroup,
			"isAdmin":      isAdmin,
			"isBotAdmin":   isBotAdmin,
			"adminIds":     adminIds,
			"participants": participants,
		})
	case *events.GroupInfo:
		demoted := make([]string, 0, len(v.Demote))
		for _, d := range v.Demote {
			demoted = append(demoted, d.String())
		}
		removed := make([]string, 0, len(v.Leave))
		for _, r := range v.Leave {
			removed = append(removed, r.String())
		}
		sender := ""
		if v.Sender != nil {
			sender = v.Sender.String()
		}
		owner := ""
		if info, err := client.GetGroupInfo(ctx, v.JID); err == nil && info != nil {
			owner = info.OwnerJID.String()
		}
		myUser := ""
		if client.Store != nil && client.Store.ID != nil {
			myUser = client.Store.ID.User
		}
		emitEvent(map[string]interface{}{
			"event":    "group_info",
			"groupJid": v.JID.String(),
			"sender":   sender,
			"owner":    owner,
			"myUser":   myUser,
			"demote":   demoted,
			"leave":    removed,
		})
	}
}

//export WaRegisterCallback
func WaRegisterCallback(cb C.EventCallback) {
	cbMu.Lock()
	eventCb = cb
	cbMu.Unlock()
}

//export WaStart
func WaStart(dbPathC *C.char) *C.char {
	dbPath := C.GoString(dbPathC)
	ctx := context.Background()
	uri := fmt.Sprintf("file:%s?_foreign_keys=on", dbPath)
	container, err := sqlstore.New(ctx, "sqlite3", uri, waLog.Stdout("DB", "WARN", true))
	if err != nil {
		return C.CString(fmt.Sprintf(`{"ok":false,"error":%q}`, err.Error()))
	}
	deviceStore, err := container.GetFirstDevice(ctx)
	if err != nil {
		return C.CString(fmt.Sprintf(`{"ok":false,"error":%q}`, err.Error()))
	}
	client = whatsmeow.NewClient(deviceStore, waLog.Stdout("WA", "WARN", true))
	client.AddEventHandler(handleWAEvent)
	if err := client.Connect(); err != nil {
		return C.CString(fmt.Sprintf(`{"ok":false,"error":%q}`, err.Error()))
	}
	return C.CString(`{"ok":true}`)
}

func jsonErr(msg string) *C.char {
	b, _ := json.Marshal(map[string]interface{}{"ok": false, "error": msg})
	return C.CString(string(b))
}

func jsonOK(extra map[string]interface{}) *C.char {
	res := map[string]interface{}{"ok": true}
	for k, v := range extra {
		res[k] = v
	}
	b, _ := json.Marshal(res)
	return C.CString(string(b))
}

func getStr(m map[string]interface{}, key string) string {
	if v, ok := m[key]; ok && v != nil {
		return fmt.Sprintf("%v", v)
	}
	return ""
}

func getGroupTarget(p map[string]interface{}) types.JID {
	s := getStr(p, "jid")
	if s == "" {
		s = getStr(p, "groupJid")
	}
	return parseJID(s)
}

func attachAudioToSticker(st *waE2E.StickerMessage, audMsg *waE2E.AudioMessage) {
	if st == nil || audMsg == nil {
		return
	}
	refl := st.ProtoReflect()
	fd := refl.Descriptor().Fields().ByName("audioMessage")
	if fd != nil {
		refl.Set(fd, protoreflect.ValueOfMessage(audMsg.ProtoReflect()))
	}
}

func encodeVarint(v uint64) []byte {
	var out []byte
	for v > 0x7F {
		out = append(out, byte((v&0x7F)|0x80))
		v >>= 7
	}
	out = append(out, byte(v))
	return out
}

func wrapGroupStatus(inner *waE2E.Message) *waE2E.Message {
	outer := &waE2E.Message{}
	refl := outer.ProtoReflect()
	fields := refl.Descriptor().Fields()
	if fd := fields.ByName("groupStatusMessageV2"); fd != nil {
		fpm := &waE2E.FutureProofMessage{Message: inner}
		refl.Set(fd, protoreflect.ValueOfMessage(fpm.ProtoReflect()))
		return outer
	}
	if fd := fields.ByName("groupStatusMessage"); fd != nil {
		fpm := &waE2E.FutureProofMessage{Message: inner}
		refl.Set(fd, protoreflect.ValueOfMessage(fpm.ProtoReflect()))
		return outer
	}
	innerBytes, err := proto.Marshal(inner)
	if err == nil {
		fpmBytes := append([]byte{0x0a}, encodeVarint(uint64(len(innerBytes)))...)
		fpmBytes = append(fpmBytes, innerBytes...)
		wireBytes := append([]byte{0xC2, 0x05}, encodeVarint(uint64(len(fpmBytes)))...)
		wireBytes = append(wireBytes, fpmBytes...)
		_ = proto.Unmarshal(wireBytes, outer)
	}
	return outer
}

//export WaExecAction
func WaExecAction(payloadC *C.char) *C.char {
	if client == nil {
		return jsonErr("WhatsApp client belum siap")
	}
	var p map[string]interface{}
	if err := json.Unmarshal([]byte(C.GoString(payloadC)), &p); err != nil {
		return jsonErr(err.Error())
	}

	ctx := context.Background()
	act := getStr(p, "action")

	switch act {
	case "sendText":
		target := parseJID(getStr(p, "jid"))
		text := getStr(p, "text")
		resp, err := client.SendMessage(ctx, target, &waE2E.Message{Conversation: proto.String(text)})
		if err != nil {
			return jsonErr(err.Error())
		}
		markSent(resp.ID)
		return jsonOK(map[string]interface{}{"id": resp.ID})

	case "editText":
		target := parseJID(getStr(p, "jid"))
		msgID := types.MessageID(getStr(p, "id"))
		text := getStr(p, "text")
		editMsg := client.BuildEdit(target, msgID, &waE2E.Message{Conversation: proto.String(text)})
		resp, err := client.SendMessage(ctx, target, editMsg)
		if err != nil {
			return jsonErr(err.Error())
		}
		markSent(resp.ID)
		return jsonOK(nil)

	case "deleteMessage":
		target := parseJID(getStr(p, "jid"))
		msgID := types.MessageID(getStr(p, "id"))
		senderStr := getStr(p, "sender")
		if keyObj, ok := p["key"].(map[string]interface{}); ok {
			if kid := getStr(keyObj, "id"); kid != "" {
				msgID = types.MessageID(kid)
			}
			if kp := getStr(keyObj, "participant"); kp != "" {
				senderStr = kp
			}
		}
		senderJID := types.EmptyJID
		if senderStr != "" {
			senderJID = parseJID(senderStr)
		}
		revokeMsg := client.BuildRevoke(target, senderJID, msgID)
		resp, err := client.SendMessage(ctx, target, revokeMsg)
		if err != nil {
			return jsonErr(err.Error())
		}
		markSent(resp.ID)
		return jsonOK(nil)

	case "sendMedia":
		target := parseJID(getStr(p, "jid"))
		mType := getStr(p, "mediaType")
		caption := getStr(p, "caption")
		raw, err := base64.StdEncoding.DecodeString(getStr(p, "mediaBase64"))
		if err != nil {
			return jsonErr(err.Error())
		}
		var msg *waE2E.Message
		switch mType {
		case "image":
			up, err := client.Upload(ctx, raw, whatsmeow.MediaImage)
			if err != nil {
				return jsonErr(err.Error())
			}
			msg = &waE2E.Message{ImageMessage: &waE2E.ImageMessage{
				URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath),
				MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256,
				FileSHA256: up.FileSHA256, FileLength: proto.Uint64(uint64(len(raw))),
				Mimetype: proto.String("image/png"), Caption: proto.String(caption),
			}}
		case "video":
			up, err := client.Upload(ctx, raw, whatsmeow.MediaVideo)
			if err != nil {
				return jsonErr(err.Error())
			}
			msg = &waE2E.Message{VideoMessage: &waE2E.VideoMessage{
				URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath),
				MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256,
				FileSHA256: up.FileSHA256, FileLength: proto.Uint64(uint64(len(raw))),
				Mimetype: proto.String("video/mp4"), Caption: proto.String(caption),
			}}
		case "audio":
			up, err := client.Upload(ctx, raw, whatsmeow.MediaAudio)
			if err != nil {
				return jsonErr(err.Error())
			}
			ptt, _ := p["ptt"].(bool)
			msg = &waE2E.Message{AudioMessage: &waE2E.AudioMessage{
				URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath),
				MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256,
				FileSHA256: up.FileSHA256, FileLength: proto.Uint64(uint64(len(raw))),
				Mimetype: proto.String("audio/ogg; codecs=opus"), PTT: proto.Bool(ptt),
			}}
		case "document":
			up, err := client.Upload(ctx, raw, whatsmeow.MediaDocument)
			if err != nil {
				return jsonErr(err.Error())
			}
			fn := getStr(p, "fileName")
			if fn == "" {
				fn = "file.bin"
			}
			mm := getStr(p, "mimetype")
			if mm == "" {
				mm = "application/octet-stream"
			}
			msg = &waE2E.Message{DocumentMessage: &waE2E.DocumentMessage{
				URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath),
				MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256,
				FileSHA256: up.FileSHA256, FileLength: proto.Uint64(uint64(len(raw))),
				Mimetype: proto.String(mm), FileName: proto.String(fn), Title: proto.String(fn), Caption: proto.String(caption),
			}}
		case "sticker":
			up, err := client.Upload(ctx, raw, whatsmeow.MediaImage)
			if err != nil {
				return jsonErr(err.Error())
			}
			isAnim := bytes.Contains(raw, []byte("ANIM")) || bytes.Contains(raw, []byte("ANMF"))
			nowSec := time.Now().Unix()
			nowMs := time.Now().UnixMilli()
			st := &waE2E.StickerMessage{
				URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath),
				MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256,
				FileSHA256: up.FileSHA256, FileLength: proto.Uint64(uint64(len(raw))),
				Mimetype: proto.String("image/webp"), IsAnimated: proto.Bool(isAnim),
				Width: proto.Uint32(512), Height: proto.Uint32(512),
				MediaKeyTimestamp: proto.Int64(nowSec), StickerSentTS: proto.Int64(nowMs),
			}
			if audB64 := getStr(p, "audioBase64"); audB64 != "" {
				if audBytes, decErr := base64.StdEncoding.DecodeString(audB64); decErr == nil && len(audBytes) > 0 {
					if upAud, upErr := client.Upload(ctx, audBytes, whatsmeow.MediaAudio); upErr == nil {
						audSec := uint32(1)
						if v, ok := p["audioSeconds"].(float64); ok && v > 0 {
							audSec = uint32(v)
						}
						audMime := getStr(p, "audioMimetype")
						if audMime == "" {
							audMime = "audio/ogg; codecs=opus"
						}
						audMsg := &waE2E.AudioMessage{
							URL: proto.String(upAud.URL), DirectPath: proto.String(upAud.DirectPath),
							MediaKey: upAud.MediaKey, FileEncSHA256: upAud.FileEncSHA256,
							FileSHA256: upAud.FileSHA256, FileLength: proto.Uint64(uint64(len(audBytes))),
							Mimetype: proto.String(audMime), Seconds: proto.Uint32(audSec),
							PTT: proto.Bool(true), MediaKeyTimestamp: proto.Int64(nowSec),
						}
						attachAudioToSticker(st, audMsg)
					}
				}
			}
			msg = &waE2E.Message{StickerMessage: st}
		default:
			return jsonErr("mediaType tidak didukung: " + mType)
		}
		resp, err := client.SendMessage(ctx, target, msg)
		if err != nil {
			return jsonErr(err.Error())
		}
		markSent(resp.ID)
		return jsonOK(map[string]interface{}{"id": resp.ID})

	case "groupParticipants", "groupParticipantsUpdate":
		gJID := getGroupTarget(p)
		mode := strings.ToLower(getStr(p, "operation"))
		if mode == "" {
			mode = strings.ToLower(getStr(p, "mode"))
		}
		var targets []types.JID
		if u := getStr(p, "userJid"); u != "" {
			targets = append(targets, parseJID(u))
		}
		if arr, ok := p["participants"].([]interface{}); ok {
			for _, item := range arr {
				s := strings.TrimSpace(fmt.Sprintf("%v", item))
				if s != "" {
					targets = append(targets, parseJID(s))
				}
			}
		}
		var change whatsmeow.ParticipantChange
		switch mode {
		case "promote":
			change = whatsmeow.ParticipantChangePromote
		case "demote":
			change = whatsmeow.ParticipantChangeDemote
		case "add":
			change = whatsmeow.ParticipantChangeAdd
		default:
			change = whatsmeow.ParticipantChangeRemove
		}
		if _, err := client.UpdateGroupParticipants(ctx, gJID, targets, change); err != nil {
			return jsonErr(err.Error())
		}
		return jsonOK(nil)

	case "groupSettingUpdate":
		gJID := getGroupTarget(p)
		setting := getStr(p, "setting")
		var err error
		switch setting {
		case "announcement":
			err = client.SetGroupAnnounce(ctx, gJID, true)
		case "not_announcement":
			err = client.SetGroupAnnounce(ctx, gJID, false)
		case "locked":
			err = client.SetGroupLocked(ctx, gJID, true)
		case "unlocked":
			err = client.SetGroupLocked(ctx, gJID, false)
		}
		if err != nil {
			return jsonErr(err.Error())
		}
		return jsonOK(nil)

	case "groupUpdateSubject":
		if err := client.SetGroupName(ctx, getGroupTarget(p), getStr(p, "subject")); err != nil {
			return jsonErr(err.Error())
		}
		return jsonOK(nil)

	case "groupUpdateDescription":
		if err := client.SetGroupTopic(ctx, getGroupTarget(p), "", "", getStr(p, "description")); err != nil {
			return jsonErr(err.Error())
		}
		return jsonOK(nil)

	case "groupInviteCode":
		code, err := client.GetGroupInviteLink(ctx, getGroupTarget(p), false)
		if err != nil {
			return jsonErr(err.Error())
		}
		codeOnly := strings.TrimPrefix(code, "https://chat.whatsapp.com/")
		return jsonOK(map[string]interface{}{"code": codeOnly, "link": code})

	case "groupRevokeInvite":
		code, err := client.GetGroupInviteLink(ctx, getGroupTarget(p), true)
		if err != nil {
			return jsonErr(err.Error())
		}
		codeOnly := strings.TrimPrefix(code, "https://chat.whatsapp.com/")
		return jsonOK(map[string]interface{}{"code": codeOnly, "link": code})

	case "groupLeave":
		if err := client.LeaveGroup(ctx, getGroupTarget(p)); err != nil {
			return jsonErr(err.Error())
		}
		return jsonOK(nil)

	case "sendGroupStatus":
		gJID := getGroupTarget(p)
		if gJID.Server != "g.us" {
			return jsonErr("Target harus berupa ID grup (@g.us)")
		}
		mType := strings.ToLower(strings.TrimSpace(getStr(p, "mediaType")))
		text := getStr(p, "text")
		var bgArgb uint32 = 0xFF111B21
		if bgHex := strings.TrimPrefix(strings.TrimSpace(getStr(p, "bgColor")), "#"); len(bgHex) == 6 {
			var parsed uint32
			if _, err := fmt.Sscanf(bgHex, "%x", &parsed); err == nil {
				bgArgb = 0xFF000000 | parsed
			}
		}
		var inner *waE2E.Message
		if (mType == "image" || mType == "sticker") && getStr(p, "mediaBase64") != "" {
			raw, _ := base64.StdEncoding.DecodeString(getStr(p, "mediaBase64"))
			up, err := client.Upload(ctx, raw, whatsmeow.MediaImage)
			if err != nil {
				return jsonErr(err.Error())
			}
			inner = &waE2E.Message{ImageMessage: &waE2E.ImageMessage{
				URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath),
				MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256,
				FileSHA256: up.FileSHA256, FileLength: proto.Uint64(uint64(len(raw))),
				Mimetype: proto.String("image/jpeg"), Caption: proto.String(text),
			}}
		} else if mType == "video" && getStr(p, "mediaBase64") != "" {
			raw, _ := base64.StdEncoding.DecodeString(getStr(p, "mediaBase64"))
			up, err := client.Upload(ctx, raw, whatsmeow.MediaVideo)
			if err != nil {
				return jsonErr(err.Error())
			}
			inner = &waE2E.Message{VideoMessage: &waE2E.VideoMessage{
				URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath),
				MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256,
				FileSHA256: up.FileSHA256, FileLength: proto.Uint64(uint64(len(raw))),
				Mimetype: proto.String("video/mp4"), Caption: proto.String(text),
			}}
		} else if mType == "audio" && getStr(p, "mediaBase64") != "" {
			raw, _ := base64.StdEncoding.DecodeString(getStr(p, "mediaBase64"))
			up, err := client.Upload(ctx, raw, whatsmeow.MediaAudio)
			if err != nil {
				return jsonErr(err.Error())
			}
			inner = &waE2E.Message{AudioMessage: &waE2E.AudioMessage{
				URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath),
				MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256,
				FileSHA256: up.FileSHA256, FileLength: proto.Uint64(uint64(len(raw))),
				Mimetype: proto.String("audio/ogg; codecs=opus"), PTT: proto.Bool(true),
			}}
		} else {
			if text == "" {
				text = "Status Grup"
			}
			inner = &waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{
				Text:           proto.String(text),
				BackgroundArgb: proto.Uint32(bgArgb),
			}}
		}
		outer := &waE2E.Message{
			GroupStatusMessageV2: &waE2E.FutureProofMessage{Message: inner},
		}
		resp, err := client.SendMessage(ctx, gJID, outer)
		if err != nil {
			return jsonErr(err.Error())
		}
		markSent(resp.ID)
		return jsonOK(nil)

	case "sendWebviewCarousel":
		target := parseJID(getStr(p, "jid"))
		rawCards, ok := p["cards"].([]interface{})
		if !ok || len(rawCards) == 0 {
			return jsonErr("cards wajib diisi")
		}
		var cards []*waE2E.InteractiveMessage
		for _, cItem := range rawCards {
			cm, ok := cItem.(map[string]interface{})
			if !ok {
				continue
			}
			rawImg, err := base64.StdEncoding.DecodeString(getStr(cm, "imageBase64"))
			if err != nil || len(rawImg) == 0 {
				continue
			}
			up, err := client.Upload(ctx, rawImg, whatsmeow.MediaImage)
			if err != nil {
				continue
			}
			imgMsg := &waE2E.ImageMessage{
				URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath),
				MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256,
				FileSHA256: up.FileSHA256, FileLength: proto.Uint64(uint64(len(rawImg))),
				Mimetype: proto.String("image/jpeg"),
			}
			btnText := getStr(cm, "buttonText")
			btnUrl := getStr(cm, "buttonUrl")
			wvParams := fmt.Sprintf("{\"display_text\":%q,\"url\":%q,\"webview_presentation\":\"full\"}", btnText, btnUrl)
			cards = append(cards, &waE2E.InteractiveMessage{
				Header: &waE2E.InteractiveMessage_Header{
					Title:              proto.String(getStr(cm, "title")),
					HasMediaAttachment: proto.Bool(true),
					Media:              &waE2E.InteractiveMessage_Header_ImageMessage{ImageMessage: imgMsg},
				},
				Body:   &waE2E.InteractiveMessage_Body{Text: proto.String(getStr(cm, "body"))},
				Footer: &waE2E.InteractiveMessage_Footer{Text: proto.String(getStr(cm, "footer"))},
				InteractiveMessage: &waE2E.InteractiveMessage_NativeFlowMessage_{
					NativeFlowMessage: &waE2E.InteractiveMessage_NativeFlowMessage{
						Buttons: []*waE2E.InteractiveMessage_NativeFlowMessage_NativeFlowButton{
							{Name: proto.String("open_webview"), ButtonParamsJSON: proto.String(wvParams)},
						},
					},
				},
			})
		}
		if len(cards) == 0 {
			return jsonErr("Tidak ada kartu valid")
		}
		msg := &waE2E.Message{
			InteractiveMessage: &waE2E.InteractiveMessage{
				Header: &waE2E.InteractiveMessage_Header{Title: proto.String(""), HasMediaAttachment: proto.Bool(false)},
				Body:   &waE2E.InteractiveMessage_Body{Text: proto.String(getStr(p, "body"))},
				Footer: &waE2E.InteractiveMessage_Footer{Text: proto.String(getStr(p, "footer"))},
				InteractiveMessage: &waE2E.InteractiveMessage_CarouselMessage_{
					CarouselMessage: &waE2E.InteractiveMessage_CarouselMessage{
						Cards:            cards,
						MessageVersion:   proto.Int32(1),
						CarouselCardType: waE2E.InteractiveMessage_CarouselMessage_HSCROLL_CARDS.Enum(),
					},
				},
			},
		}
		bizNodes := []waBinary.Node{
			{
				Tag: "biz",
				Content: []waBinary.Node{
					{
						Tag:   "interactive",
						Attrs: waBinary.Attrs{"type": "native_flow", "v": "1"},
						Content: []waBinary.Node{
							{Tag: "native_flow", Attrs: waBinary.Attrs{"v": "9", "name": "mixed"}},
						},
					},
				},
			},
		}
		resp, err := client.SendMessage(ctx, target, msg, whatsmeow.SendRequestExtra{AdditionalNodes: &bizNodes})
		if err != nil {
			return jsonErr("SendMessage webview carousel gagal: " + err.Error())
		}
		markSent(resp.ID)
		return jsonOK(map[string]interface{}{"id": resp.ID})
	case "sendWebviewCard":
		target := parseJID(getStr(p, "jid"))
		imgB64 := getStr(p, "imageBase64")
		rawImg, err := base64.StdEncoding.DecodeString(imgB64)
		if err != nil || len(rawImg) == 0 {
			return jsonErr("imageBase64 tidak valid")
		}
		up, err := client.Upload(ctx, rawImg, whatsmeow.MediaImage)
		if err != nil {
			return jsonErr("Upload thumbnail gagal: " + err.Error())
		}
		imgMsg := &waE2E.ImageMessage{
			URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath),
			MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256,
			FileSHA256: up.FileSHA256, FileLength: proto.Uint64(uint64(len(rawImg))),
			Mimetype: proto.String("image/jpeg"),
		}
		wvUrl := getStr(p, "webviewUrl")
		wvBtnText := getStr(p, "buttonText")
		if wvBtnText == "" {
			wvBtnText = "▶ Buka Anime Player"
		}
		wvParams := fmt.Sprintf("{\"display_text\":%q,\"url\":%q,\"webview_presentation\":\"full\"}", wvBtnText, wvUrl)
		singleMsg := &waE2E.Message{
			InteractiveMessage: &waE2E.InteractiveMessage{
				Header: &waE2E.InteractiveMessage_Header{
					Title:              proto.String(getStr(p, "title")),
					HasMediaAttachment: proto.Bool(true),
					Media:              &waE2E.InteractiveMessage_Header_ImageMessage{ImageMessage: imgMsg},
				},
				Body:   &waE2E.InteractiveMessage_Body{Text: proto.String(getStr(p, "body"))},
				Footer: &waE2E.InteractiveMessage_Footer{Text: proto.String(getStr(p, "footer"))},
				InteractiveMessage: &waE2E.InteractiveMessage_NativeFlowMessage_{
					NativeFlowMessage: &waE2E.InteractiveMessage_NativeFlowMessage{
						Buttons: []*waE2E.InteractiveMessage_NativeFlowMessage_NativeFlowButton{
							{
								Name:             proto.String("open_webview"),
								ButtonParamsJSON: proto.String(wvParams),
							},
						},
					},
				},
			},
		}
		bizNodes := []waBinary.Node{
			{
				Tag: "biz",
				Content: []waBinary.Node{
					{
						Tag:   "interactive",
						Attrs: waBinary.Attrs{"type": "native_flow", "v": "1"},
						Content: []waBinary.Node{
							{Tag: "native_flow", Attrs: waBinary.Attrs{"v": "9", "name": "mixed"}},
						},
					},
				},
			},
		}
		resp, err := client.SendMessage(ctx, target, singleMsg, whatsmeow.SendRequestExtra{AdditionalNodes: &bizNodes})
		if err != nil {
			return jsonErr("SendMessage webview gagal: " + err.Error())
		}
		markSent(resp.ID)
		return jsonOK(map[string]interface{}{"id": resp.ID})
	case "sendVideoCard":
		target := parseJID(getStr(p, "jid"))
		videoPath := getStr(p, "videoPath")
		var rawVid []byte
		var err error
		if videoPath != "" {
			rawVid, err = os.ReadFile(videoPath)
			if err != nil {
				return jsonErr("Gagal membaca file video: " + err.Error())
			}
		} else {
			b64 := getStr(p, "videoBase64")
			if b64 == "" {
				return jsonErr("videoPath atau videoBase64 wajib diisi")
			}
			rawVid, err = base64.StdEncoding.DecodeString(b64)
			if err != nil {
				return jsonErr("Decode videoBase64 gagal: " + err.Error())
			}
		}
		up, err := client.Upload(ctx, rawVid, whatsmeow.MediaVideo)
		if err != nil {
			return jsonErr("Upload video gagal: " + err.Error())
		}
		vidMsg := &waE2E.VideoMessage{
			URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath),
			MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256,
			FileSHA256: up.FileSHA256, FileLength: proto.Uint64(uint64(len(rawVid))),
			Mimetype: proto.String("video/mp4"),
		}
		var nfButtons []*waE2E.InteractiveMessage_NativeFlowMessage_NativeFlowButton
		if rawBtns, ok := p["buttons"].([]interface{}); ok {
			for _, bItem := range rawBtns {
				bm, ok := bItem.(map[string]interface{})
				if !ok {
					continue
				}
				bText := getStr(bm, "text")
				bId := getStr(bm, "id")
				bUrl := getStr(bm, "url")
				if bUrl != "" {
					bp := fmt.Sprintf("{\"display_text\":%q,\"url\":%q,\"merchant_url\":%q}", bText, bUrl, bUrl)
					nfButtons = append(nfButtons, &waE2E.InteractiveMessage_NativeFlowMessage_NativeFlowButton{
						Name: proto.String("cta_url"), ButtonParamsJSON: proto.String(bp),
					})
				} else if bText != "" {
					if bId == "" {
						bId = bText
					}
					bp := fmt.Sprintf("{\"display_text\":%q,\"id\":%q}", bText, bId)
					nfButtons = append(nfButtons, &waE2E.InteractiveMessage_NativeFlowMessage_NativeFlowButton{
						Name: proto.String("quick_reply"), ButtonParamsJSON: proto.String(bp),
					})
				}
			}
		}
		singleMsg := &waE2E.Message{
			InteractiveMessage: &waE2E.InteractiveMessage{
				Header: &waE2E.InteractiveMessage_Header{
					Title:              proto.String(getStr(p, "title")),
					HasMediaAttachment: proto.Bool(true),
					Media:              &waE2E.InteractiveMessage_Header_VideoMessage{VideoMessage: vidMsg},
				},
				Body:   &waE2E.InteractiveMessage_Body{Text: proto.String(getStr(p, "body"))},
				Footer: &waE2E.InteractiveMessage_Footer{Text: proto.String(getStr(p, "footer"))},
				InteractiveMessage: &waE2E.InteractiveMessage_NativeFlowMessage_{
					NativeFlowMessage: &waE2E.InteractiveMessage_NativeFlowMessage{Buttons: nfButtons},
				},
			},
		}
		bizNodes := []waBinary.Node{
			{
				Tag: "biz",
				Content: []waBinary.Node{
					{
						Tag:   "interactive",
						Attrs: waBinary.Attrs{"type": "native_flow", "v": "1"},
						Content: []waBinary.Node{
							{Tag: "native_flow", Attrs: waBinary.Attrs{"v": "9", "name": "mixed"}},
						},
					},
				},
			},
		}
		resp, err := client.SendMessage(ctx, target, singleMsg, whatsmeow.SendRequestExtra{AdditionalNodes: &bizNodes})
		if err != nil {
			vidMsg.Caption = proto.String(getStr(p, "title") + "\n" + getStr(p, "body"))
			resp, err = client.SendMessage(ctx, target, &waE2E.Message{VideoMessage: vidMsg})
			if err != nil {
				return jsonErr("SendMessage video card gagal: " + err.Error())
			}
		}
		markSent(resp.ID)
		return jsonOK(map[string]interface{}{"id": resp.ID})
	case "sendCarousel":
		target := parseJID(getStr(p, "jid"))
		bodyText := getStr(p, "body")
		footerText := getStr(p, "footer")
		rawCards, ok := p["cards"].([]interface{})
		if !ok || len(rawCards) == 0 {
			return jsonErr("Daftar kartu carousel kosong")
		}
		var cards []*waE2E.InteractiveMessage
		for i, item := range rawCards {
			if i >= 7 {
				break
			}
			cm, ok := item.(map[string]interface{})
			if !ok {
				continue
			}
			b64 := getStr(cm, "imageBase64")
			if b64 == "" {
				continue
			}
			raw, err := base64.StdEncoding.DecodeString(b64)
			if err != nil {
				continue
			}
			up, err := client.Upload(ctx, raw, whatsmeow.MediaImage)
			if err != nil {
				continue
			}
			imgMsg := &waE2E.ImageMessage{
				URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath),
				MediaKey: up.MediaKey, FileEncSHA256: up.FileEncSHA256,
				FileSHA256: up.FileSHA256, FileLength: proto.Uint64(uint64(len(raw))),
				Mimetype: proto.String("image/jpeg"),
			}
			btnText := getStr(cm, "buttonText")
			if btnText == "" {
				btnText = "Lihat Gambar"
			}
			btnURL := getStr(cm, "buttonUrl")
			if btnURL == "" {
				btnURL = "https://www.pinterest.com"
			}
			btnParams := fmt.Sprintf("{\"display_text\":%q,\"url\":%q,\"merchant_url\":%q}", btnText, btnURL, btnURL)
			cards = append(cards, &waE2E.InteractiveMessage{
				Header: &waE2E.InteractiveMessage_Header{
					Title:              proto.String(getStr(cm, "title")),
					HasMediaAttachment: proto.Bool(true),
					Media:              &waE2E.InteractiveMessage_Header_ImageMessage{ImageMessage: imgMsg},
				},
				Body:   &waE2E.InteractiveMessage_Body{Text: proto.String(getStr(cm, "body"))},
				Footer: &waE2E.InteractiveMessage_Footer{Text: proto.String(getStr(cm, "footer"))},
				InteractiveMessage: &waE2E.InteractiveMessage_NativeFlowMessage_{
					NativeFlowMessage: &waE2E.InteractiveMessage_NativeFlowMessage{
						Buttons: []*waE2E.InteractiveMessage_NativeFlowMessage_NativeFlowButton{
							{Name: proto.String("cta_url"), ButtonParamsJSON: proto.String(btnParams)},
						},
					},
				},
			})
		}
		if len(cards) == 0 {
			return jsonErr("Semua gambar kartu gagal diunggah")
		}
		directMsg := &waE2E.Message{
			InteractiveMessage: &waE2E.InteractiveMessage{
				Header: &waE2E.InteractiveMessage_Header{
					Title:              proto.String(""),
					HasMediaAttachment: proto.Bool(false),
				},
				Body:   &waE2E.InteractiveMessage_Body{Text: proto.String(bodyText)},
				Footer: &waE2E.InteractiveMessage_Footer{Text: proto.String(footerText)},
				InteractiveMessage: &waE2E.InteractiveMessage_CarouselMessage_{
					CarouselMessage: &waE2E.InteractiveMessage_CarouselMessage{
						Cards:            cards,
						MessageVersion:   proto.Int32(1),
						CarouselCardType: waE2E.InteractiveMessage_CarouselMessage_HSCROLL_CARDS.Enum(),
					},
				},
			},
		}
		bizNodes := []waBinary.Node{
			{
				Tag: "biz",
				Content: []waBinary.Node{
					{
						Tag:   "interactive",
						Attrs: waBinary.Attrs{"type": "native_flow", "v": "1"},
						Content: []waBinary.Node{
							{
								Tag:   "native_flow",
								Attrs: waBinary.Attrs{"v": "9", "name": "mixed"},
							},
						},
					},
				},
			},
		}
		resp, err := client.SendMessage(ctx, target, directMsg, whatsmeow.SendRequestExtra{AdditionalNodes: &bizNodes})
		if err != nil {
			wrapped := &waE2E.Message{
				ViewOnceMessage: &waE2E.FutureProofMessage{Message: directMsg},
			}
			resp, err = client.SendMessage(ctx, target, wrapped)
			if err != nil {
				return jsonErr("SendMessage carousel gagal: " + err.Error())
			}
		}
		markSent(resp.ID)
		fmt.Printf("[CAROUSEL] Terkirim %d kartu ID: %s\n", len(cards), resp.ID)
		return jsonOK(map[string]interface{}{"id": resp.ID, "count": len(cards)})
	default:
		return jsonErr("Action tidak dikenal di FFI: " + act)
	}
}

//export WaFreeString
func WaFreeString(s *C.char) {
	if s != nil {
		C.free(unsafe.Pointer(s))
	}
}

var _ = waCommon.MessageKey{}

func main() {}
