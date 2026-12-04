import base64
import json
import os
import sqlite3
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import requests
from neonize.client import NewClient
from neonize.events import ConnectedEv, MessageEv, StreamReplacedEv, event
from neonize.utils.enum import ParticipantChange
from neonize.utils.jid import build_jid

PHONE_NUMBER = "6285182818193"
BRIDGE_URL = "http://127.0.0.1:8765/msg"
ACTION_PORT = 8766
SESSION_DB = "/data/data/com.termux/files/home/xenius-bot/xenius_python.sqlite3"
MAX_MEDIA_BYTES = 25 * 1024 * 1024

client = NewClient(SESSION_DB)
sent_ids = set()
group_cache = {}
CACHE_TTL = 20


def is_paired(db_path: str) -> bool:
    if not os.path.exists(db_path):
        return False
    try:
        conn = sqlite3.connect(db_path)
        cur = conn.execute("SELECT jid FROM whatsmeow_device WHERE jid IS NOT NULL AND jid != '' LIMIT 1")
        row = cur.fetchone()
        conn.close()
        return bool(row)
    except Exception:
        return False


def jid_to_str(jid) -> str:
    if not jid or not getattr(jid, "User", ""):
        return ""
    server = getattr(jid, "Server", "") or "s.whatsapp.net"
    return f"{jid.User}@{server}"


def parse_jid(jid_str: str):
    user, _, server = str(jid_str or "").partition("@")
    return build_jid(user, server or "s.whatsapp.net")


def get_bot_ids(c: NewClient):
    ids = set()
    if PHONE_NUMBER:
        ids.add(f"{PHONE_NUMBER}@s.whatsapp.net")
    try:
        me = c.get_me()
        for attr in ("JID", "LID", "PhoneNumber"):
            val = jid_to_str(getattr(me, attr, None))
            if val:
                ids.add(val)
    except Exception:
        pass
    return ids


def execute_wa_action(payload: dict):
    act = payload.get("action")
    jid_str = payload.get("jid", "")
    target = parse_jid(jid_str)

    if act == "groupSettingUpdate":
        setting = payload.get("setting")
        if setting == "announcement":
            client.set_group_announce(target, True)
        elif setting == "not_announcement":
            client.set_group_announce(target, False)
        elif setting == "locked":
            client.set_group_locked(target, True)
        elif setting == "unlocked":
            client.set_group_locked(target, False)
        return {"ok": True}

    if act == "groupParticipantsUpdate":
        op_map = {
            "add": ParticipantChange.ADD,
            "remove": ParticipantChange.REMOVE,
            "promote": ParticipantChange.PROMOTE,
            "demote": ParticipantChange.DEMOTE,
        }
        change = op_map.get(payload.get("operation"))
        if not change:
            raise ValueError(f"Operasi tidak dikenal: {payload.get('operation')}")
        members = [parse_jid(p) for p in payload.get("participants", []) if p]
        client.update_group_participants(target, members, change)
        group_cache.pop(jid_str, None)
        return {"ok": True}

    if act == "groupUpdateSubject":
        client.set_group_name(target, str(payload.get("subject", "")))
        return {"ok": True}

    if act == "groupUpdateDescription":
        desc = str(payload.get("description", ""))
        if hasattr(client, "set_group_description"):
            client.set_group_description(target, desc)
        else:
            client.set_group_topic(target, "", "", desc)
        return {"ok": True}

    if act == "groupInviteCode":
        link = client.get_group_invite_link(target, reset=False) or ""
        code = link.replace("https://chat.whatsapp.com/", "").strip()
        return {"ok": True, "code": code}

    if act == "groupRevokeInvite":
        link = client.get_group_invite_link(target, reset=True) or ""
        code = link.replace("https://chat.whatsapp.com/", "").strip()
        return {"ok": True, "code": code}

    if act == "groupLeave":
        client.leave_group(target)
        return {"ok": True}

    if act == "deleteMessage":
        key = payload.get("key") or {}
        msg_id = key.get("id", "")
        sender_str = key.get("participant") or jid_str
        if msg_id:
            client.revoke_message(target, parse_jid(sender_str), msg_id)
        return {"ok": True}

    return {"ok": True}


class ActionHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length).decode("utf-8") if length else "{}"
        try:
            payload = json.loads(raw)
            res = execute_wa_action(payload)
            body = json.dumps(res).encode("utf-8")
            self.send_response(200)
        except Exception as e:
            print(f"[ACTION ERROR] {e}", flush=True)
            body = json.dumps({"ok": False, "error": str(e)}).encode("utf-8")
            self.send_response(500)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        return


def start_action_server():
    srv = ThreadingHTTPServer(("127.0.0.1", ACTION_PORT), ActionHandler)
    srv.serve_forever()


def get_group_context(c: NewClient, chat_jid, chat_str: str, sender_ids: set, is_from_me: bool):
    bot_ids = get_bot_ids(c)
    bot_jid = next((x for x in bot_ids if x.endswith("@s.whatsapp.net")), f"{PHONE_NUMBER}@s.whatsapp.net")
    bot_lid = next((x for x in bot_ids if x.endswith("@lid")), "")

    if not chat_str.endswith("@g.us"):
        return {
            "isGroup": False,
            "isAdmin": False,
            "isBotAdmin": False,
            "botJid": bot_jid,
            "botLid": bot_lid,
            "adminIds": [],
            "participants": [],
        }

    now = time.time()
    cached = group_cache.get(chat_str)
    if cached and (now - cached["ts"] < CACHE_TTL):
        participants = cached["participants"]
    else:
        participants = []
        try:
            ginfo = c.get_group_info(chat_jid)
            for p in getattr(ginfo, "Participants", []):
                p_jid = jid_to_str(getattr(p, "JID", None))
                p_lid = jid_to_str(getattr(p, "LID", None))
                p_num = jid_to_str(getattr(p, "PhoneNumber", None))
                is_adm = bool(getattr(p, "IsAdmin", False) or getattr(p, "IsSuperAdmin", False))
                all_p_ids = [x for x in (p_jid, p_lid, p_num) if x]
                if all_p_ids:
                    participants.append({
                        "id": p_lid or p_jid or p_num,
                        "jid": p_num or (p_jid if p_jid.endswith("@s.whatsapp.net") else ""),
                        "lid": p_lid or (p_jid if p_jid.endswith("@lid") else ""),
                        "allIds": all_p_ids,
                        "admin": "admin" if is_adm else None,
                        "isAdmin": is_adm,
                    })
            if participants:
                group_cache[chat_str] = {"ts": now, "participants": participants}
        except Exception as e:
            print(f"[GROUP INFO WARN] {e}", flush=True)

    admin_ids = set()
    for p in participants:
        if p["isAdmin"]:
            admin_ids.update(p.get("allIds", []))

    if is_from_me:
        sender_ids = sender_ids | bot_ids

    is_bot_admin = bool(bot_ids & admin_ids)
    is_sender_admin = bool((sender_ids & admin_ids) or (is_from_me and is_bot_admin))

    if is_sender_admin:
        admin_ids.update(sender_ids)
    if is_bot_admin:
        admin_ids.update(bot_ids)

    return {
        "isGroup": True,
        "isAdmin": is_sender_admin,
        "isBotAdmin": is_bot_admin,
        "botJid": bot_jid,
        "botLid": bot_lid,
        "adminIds": list(admin_ids),
        "participants": participants,
    }


def unwrap_message(msg):
    if not msg:
        return None
    for wrapper in ("ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2", "viewOnceMessageV2Extension", "documentWithCaptionMessage", "deviceSentMessage"):
        if msg.HasField(wrapper):
            sub = getattr(msg, wrapper)
            if sub.HasField("message"):
                return unwrap_message(sub.message)
    if msg.HasField("editedMessage") and msg.editedMessage.HasField("message"):
        return unwrap_message(msg.editedMessage.message)
    return msg


def extract_text(msg) -> str:
    msg = unwrap_message(msg)
    if not msg:
        return ""
    if msg.conversation:
        return msg.conversation
    if msg.HasField("extendedTextMessage") and msg.extendedTextMessage.text:
        return msg.extendedTextMessage.text
    if msg.HasField("imageMessage") and msg.imageMessage.caption:
        return msg.imageMessage.caption
    if msg.HasField("videoMessage") and msg.videoMessage.caption:
        return msg.videoMessage.caption
    if msg.HasField("documentMessage") and msg.documentMessage.caption:
        return msg.documentMessage.caption
    return ""


def inspect_webp_riff(data: bytes) -> dict:
    if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return {"valid": False, "size": len(data)}
    pos = 12
    chunks = []
    exif_json = ""
    while pos + 8 <= len(data):
        fourcc = data[pos:pos+4].decode("latin1", errors="replace")
        csize = int.from_bytes(data[pos+4:pos+8], "little")
        payload = data[pos+8:pos+8+csize]
        chunks.append(f"{fourcc}({csize}B)")
        if fourcc == "EXIF":
            idx = payload.find(b"{")
            if idx != -1:
                exif_json = payload[idx:].rstrip(b"\x00").decode("utf-8", errors="replace")
        pos += 8 + csize + (csize % 2)
    return {"valid": True, "size": len(data), "chunks": chunks, "exif": exif_json}


def inspect_media_container(msg):
    msg = unwrap_message(msg)
    if not msg:
        return None
    if msg.HasField("stickerMessage"):
        size = int(getattr(msg.stickerMessage, "fileLength", 0) or 0)
        msg_fields = [f.name for f, _ in msg.ListFields()]
        proto_fields = {"_msgFields": msg_fields}
        for fdesc, fval in msg.stickerMessage.ListFields():
            if fdesc.name == "contextInfo":
                ctx_fields = {}
                for cf, cv in fval.ListFields():
                    ctx_fields[cf.name] = f"<bytes:{len(cv)}>" if isinstance(cv, (bytes, bytearray)) else str(cv)[:100]
                proto_fields["contextInfo"] = ctx_fields
            elif isinstance(fval, (bytes, bytearray)):
                proto_fields[fdesc.name] = f"<bytes:{len(fval)}>"
            else:
                proto_fields[fdesc.name] = str(fval)[:120]
        proto_fields["_allSchemaFields"] = [f.name for f in msg.stickerMessage.DESCRIPTOR.fields]
        return {"type": "sticker", "seconds": 0, "ptt": False, "size": size, "container": msg, "proto": proto_fields}
    if False and msg.HasField("stickerMessage"):
        size = int(getattr(msg.stickerMessage, "fileLength", 0) or 0)
        proto_fields = {}
        for fdesc, fval in msg.stickerMessage.ListFields():
            if isinstance(fval, (bytes, bytearray)):
                proto_fields[fdesc.name] = f"<bytes:{len(fval)}>"
            elif fdesc.name == "contextInfo":
                proto_fields[fdesc.name] = "<contextInfo>"
            else:
                proto_fields[fdesc.name] = str(fval)[:120]
        return {"type": "sticker", "seconds": 0, "ptt": False, "size": size, "container": msg, "proto": proto_fields}
    if msg.HasField("imageMessage"):
        size = int(getattr(msg.imageMessage, "fileLength", 0) or 0)
        return {"type": "image", "seconds": 0, "ptt": False, "size": size, "container": msg}
    if msg.HasField("videoMessage"):
        size = int(getattr(msg.videoMessage, "fileLength", 0) or 0)
        sec = int(getattr(msg.videoMessage, "seconds", 0) or 0)
        return {"type": "video", "seconds": sec, "ptt": False, "size": size, "container": msg}
    if msg.HasField("ptvMessage"):
        size = int(getattr(msg.ptvMessage, "fileLength", 0) or 0)
        sec = int(getattr(msg.ptvMessage, "seconds", 0) or 0)
        return {"type": "video", "seconds": sec, "ptt": False, "size": size, "container": msg}
    if msg.HasField("audioMessage"):
        size = int(getattr(msg.audioMessage, "fileLength", 0) or 0)
        sec = int(getattr(msg.audioMessage, "seconds", 0) or 0)
        ptt = bool(getattr(msg.audioMessage, "ptt", False))
        return {"type": "audio", "seconds": sec, "ptt": ptt, "size": size, "container": msg}
    return None


def extract_attached_media(c: NewClient, raw_msg, text: str):
    cmd_hint = text.lower()
    needs_media = any(k in cmd_hint for k in ("audiosticker", "asticker", "stikeraudio", "saudio", "sticker", "stiker", "toimg", "tomp3"))
    if not needs_media:
        return None

    msg = unwrap_message(raw_msg)
    if not msg:
        return None

    info = inspect_media_container(msg)
    is_quoted = False

    if not info:
        for _, sub in msg.ListFields():
            if hasattr(sub, "HasField") and sub.HasField("contextInfo"):
                if sub.contextInfo.HasField("quotedMessage"):
                    info = inspect_media_container(sub.contextInfo.quotedMessage)
                    if info:
                        is_quoted = True
                        break

    if not info:
        return None
    if info["size"] and info["size"] > MAX_MEDIA_BYTES:
        return {"type": info["type"], "tooLarge": True, "seconds": info["seconds"], "ptt": info["ptt"], "isQuoted": is_quoted}

    try:
        raw_bytes = c.download_any(info["container"])
        if not raw_bytes:
            print("[MEDIA WARN] download_any kosong", flush=True)
            return None
        print(f"[MEDIA] type={info['type']} quoted={is_quoted} bytes={len(raw_bytes)} sec={info['seconds']}", flush=True)
        if info["type"] == "sticker":
            riff_info = inspect_webp_riff(raw_bytes)
            print(f"[STICKER INSPECT] proto={info.get('proto')} riff={riff_info}", flush=True)
            return {
                "type": "sticker",
                "riff": riff_info,
                "proto": info.get("proto", {}),
                "isQuoted": is_quoted,
            }
        if info["type"] == "sticker":
            riff_info = inspect_webp_riff(raw_bytes)
            print(f"[STICKER INSPECT] proto={info.get('proto')} riff={riff_info}", flush=True)
            return {
                "type": "sticker",
                "riff": riff_info,
                "proto": info.get("proto", {}),
                "isQuoted": is_quoted,
            }
        if info["type"] == "sticker":
            riff_info = inspect_webp_riff(raw_bytes)
            print(f"[STICKER INSPECT] proto={info.get('proto')} riff={riff_info}", flush=True)
            return {
                "type": "sticker",
                "riff": riff_info,
                "proto": info.get("proto", {}),
                "isQuoted": is_quoted,
            }
        return {
            "type": info["type"],
            "base64": base64.b64encode(raw_bytes).decode("ascii"),
            "seconds": info["seconds"],
            "ptt": info["ptt"],
            "isQuoted": is_quoted,
        }
    except Exception as e:
        print(f"[MEDIA DOWNLOAD WARN] {e}", flush=True)
        return None


def request_pairing():
    time.sleep(3)
    for attempt in range(1, 5):
        try:
            code = client.PairPhone(PHONE_NUMBER, show_push_notification=True)
            if code:
                print(f"\n[PAIRING CODE XENIUS AI] : {code}\n", flush=True)
            return
        except Exception as e:
            print(f"[PAIRING RETRY {attempt}/4] Menunggu socket siap ({e})...", flush=True)
            time.sleep(3)


@client.event(ConnectedEv)
def on_connected(c: NewClient, _: ConnectedEv):
    print("\n[ONLINE] XENIUS AI Python (neonize) terhubung!\n", flush=True)


@client.event(StreamReplacedEv)
def on_replaced(c: NewClient, _: StreamReplacedEv):
    print("\n[REPLACED] Sesi diambil alih proses lain, menutup...\n", flush=True)
    os._exit(0)


def set_proto_field(msg_obj, candidates, value):
    if value is None:
        return
    fields = msg_obj.DESCRIPTOR.fields_by_name
    for name in candidates:
        if name in fields:
            setattr(msg_obj, name, value)
            return


def send_webp_sticker(c: NewClient, target, webp_bytes: bytes, audio_bytes: bytes = None, audio_seconds: int = 1, audio_mime: str = "audio/ogg; codecs=opus"):
    from neonize.proto.waE2E.WAWebProtobufsE2E_pb2 import AudioMessage, Message, StickerMessage
    from neonize.utils.enum import MediaType

    try:
        up = c.upload(webp_bytes, MediaType.MediaImage)
    except TypeError:
        up = c.upload(webp_bytes)

    is_anim = (b"ANIM" in webp_bytes) or (b"ANMF" in webp_bytes)
    st = StickerMessage()

    set_proto_field(st, ["URL", "url"], getattr(up, "url", None) or getattr(up, "URL", ""))
    set_proto_field(st, ["directPath", "direct_path"], getattr(up, "direct_path", None) or getattr(up, "DirectPath", ""))
    set_proto_field(st, ["mediaKey", "media_key"], getattr(up, "media_key", None) or getattr(up, "MediaKey", b""))
    set_proto_field(st, ["fileEncSHA256", "file_enc_sha256", "fileEncSha256"], getattr(up, "file_enc_sha256", None) or getattr(up, "FileEncSHA256", b""))
    set_proto_field(st, ["fileSHA256", "file_sha256", "fileSha256"], getattr(up, "file_sha256", None) or getattr(up, "FileSHA256", b""))
    set_proto_field(st, ["fileLength", "file_length"], getattr(up, "file_length", None) or getattr(up, "FileLength", len(webp_bytes)))
    set_proto_field(st, ["mediaKeyTimestamp", "media_key_timestamp"], int(time.time()))
    set_proto_field(st, ["stickerSentTS", "sticker_sent_ts"], int(time.time() * 1000))
    set_proto_field(st, ["mimetype"], "image/webp")
    set_proto_field(st, ["isAnimated", "is_animated"], is_anim)
    set_proto_field(st, ["width"], 512)
    set_proto_field(st, ["height"], 512)

    if audio_bytes and "audioMessage" in st.DESCRIPTOR.fields_by_name:
        try:
            up_aud = c.upload(audio_bytes, MediaType.MediaAudio)
        except TypeError:
            up_aud = c.upload(audio_bytes)

        aud = AudioMessage()
        set_proto_field(aud, ["URL", "url"], getattr(up_aud, "url", None) or getattr(up_aud, "URL", ""))
        set_proto_field(aud, ["directPath", "direct_path"], getattr(up_aud, "direct_path", None) or getattr(up_aud, "DirectPath", ""))
        set_proto_field(aud, ["mediaKey", "media_key"], getattr(up_aud, "media_key", None) or getattr(up_aud, "MediaKey", b""))
        set_proto_field(aud, ["fileEncSHA256", "file_enc_sha256", "fileEncSha256"], getattr(up_aud, "file_enc_sha256", None) or getattr(up_aud, "FileEncSHA256", b""))
        set_proto_field(aud, ["fileSHA256", "file_sha256", "fileSha256"], getattr(up_aud, "file_sha256", None) or getattr(up_aud, "FileSHA256", b""))
        set_proto_field(aud, ["fileLength", "file_length"], getattr(up_aud, "file_length", None) or getattr(up_aud, "FileLength", len(audio_bytes)))
        set_proto_field(aud, ["mediaKeyTimestamp", "media_key_timestamp"], int(time.time()))
        set_proto_field(aud, ["mimetype"], audio_mime or "audio/ogg; codecs=opus")
        set_proto_field(aud, ["seconds"], max(1, int(audio_seconds or 1)))
        set_proto_field(aud, ["ptt"], False)
        st.audioMessage.CopyFrom(aud)

    return c.send_message(target, Message(stickerMessage=st))

@client.event(MessageEv)
def on_message(c: NewClient, message: MessageEv):
    try:
        msg_id = getattr(message.Info, "ID", "")
        if msg_id and msg_id in sent_ids:
            return

        src = message.Info.MessageSource
        chat_str = jid_to_str(src.Chat)
        if not chat_str or chat_str == "status@broadcast":
            return

        sender_str = jid_to_str(src.Sender) or chat_str
        sender_alt = jid_to_str(getattr(src, "SenderAlt", None))
        sender_ids = {x for x in (sender_str, sender_alt) if x}

        text = extract_text(message.Message).strip()
        if not text:
            return

        media_payload = extract_attached_media(c, message.Message, text)
        gctx = get_group_context(c, src.Chat, chat_str, sender_ids, bool(src.IsFromMe))
        print(f"[IN] {sender_str} (admin={gctx['isAdmin']}, botAdmin={gctx['isBotAdmin']}) -> {text[:60]}", flush=True)

        resp = requests.post(
            BRIDGE_URL,
            json={
                "chat": chat_str,
                "sender": sender_str,
                "pushName": message.Info.Pushname or "User",
                "fromMe": bool(src.IsFromMe),
                "id": msg_id,
                "text": text,
                "media": media_payload,
                **gctx,
            },
            timeout=90,
        )
        data = resp.json()

        for item in data.get("replies", []):
            target = parse_jid(item.get("jid") or chat_str)
            media_type = item.get("mediaType")
            caption = item.get("caption") or item.get("text") or ""
            res = None

            if media_type and item.get("mediaBase64"):
                raw_bytes = base64.b64decode(item["mediaBase64"])
                if media_type == "image":
                    res = c.send_image(target, raw_bytes, caption=caption)
                elif media_type == "video":
                    res = c.send_video(target, raw_bytes, caption=caption)
                elif media_type == "audio":
                    try:
                        res = c.send_audio(target, raw_bytes, ptt=bool(item.get("ptt", False)))
                    except TypeError:
                        res = c.send_audio(target, raw_bytes)
                elif media_type == "sticker":
                    aud_bytes = base64.b64decode(item["audioBase64"]) if item.get("audioBase64") else None
                    res = send_webp_sticker(
                        c,
                        target,
                        raw_bytes,
                        audio_bytes=aud_bytes,
                        audio_seconds=int(item.get("audioSeconds") or 1),
                        audio_mime=item.get("audioMimetype") or "audio/ogg; codecs=opus",
                    )
                elif media_type == "document":
                    res = c.send_document(
                        target,
                        raw_bytes,
                        filename=item.get("fileName") or "file.bin",
                        caption=caption,
                    )
            elif item.get("text"):
                res = c.send_message(target, item["text"])

            rid = getattr(res, "ID", None)
            if rid:
                sent_ids.add(rid)
                if len(sent_ids) > 300:
                    sent_ids.pop()
    except Exception as e:
        print(f"[PY HANDLER ERROR] {e}", flush=True)


if __name__ == "__main__":
    threading.Thread(target=start_action_server, daemon=True).start()
    if not is_paired(SESSION_DB):
        threading.Thread(target=request_pairing, daemon=True).start()
    client.connect()
    event.wait()
