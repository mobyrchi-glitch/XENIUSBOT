import base64
import os
import sqlite3
import threading
import time
import requests
from neonize.client import NewClient
from neonize.events import ConnectedEv, MessageEv, event
from neonize.utils.jid import build_jid

PHONE_NUMBER = "6285182818193"  # Nomor WhatsApp bot (awali 62)
BRIDGE_URL = "http://127.0.0.1:8765/msg"
SESSION_DB = "/data/data/com.termux/files/home/xenius-bot/xenius_python.sqlite3"

client = NewClient(SESSION_DB)
sent_ids = set()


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
    user, _, server = jid_str.partition("@")
    return build_jid(user, server or "s.whatsapp.net")


def extract_text(msg) -> str:
    if not msg:
        return ""
    if msg.HasField("ephemeralMessage") and msg.ephemeralMessage.HasField("message"):
        return extract_text(msg.ephemeralMessage.message)
    if msg.HasField("deviceSentMessage") and msg.deviceSentMessage.HasField("message"):
        return extract_text(msg.deviceSentMessage.message)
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


def request_pairing():
    time.sleep(3)
    for attempt in range(1, 4):
        try:
            code = client.PairPhone(PHONE_NUMBER, show_push_notification=True)
            if code:
                print(f"\n[PAIRING CODE XENIUS AI] : {code}\n", flush=True)
            return
        except Exception as e:
            print(f"[PAIRING RETRY {attempt}/3] Menunggu koneksi socket ({e})...", flush=True)
            time.sleep(3)


@client.event(ConnectedEv)
def on_connected(c: NewClient, _: ConnectedEv):
    print("\n[ONLINE] XENIUS AI Python (neonize) terhubung!\n", flush=True)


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
        text = extract_text(message.Message).strip()
        if not text:
            return

        print(f"[IN] {sender_str} -> {text[:60]}", flush=True)

        resp = requests.post(
            BRIDGE_URL,
            json={
                "chat": chat_str,
                "sender": sender_str,
                "pushName": message.Info.Pushname or "User",
                "fromMe": bool(src.IsFromMe),
                "id": msg_id,
                "text": text,
            },
            timeout=60,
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
                    res = c.send_audio(target, raw_bytes)
                elif media_type == "sticker":
                    res = c.send_sticker(target, raw_bytes)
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
    if not is_paired(SESSION_DB):
        threading.Thread(target=request_pairing, daemon=True).start()
    client.connect()
    event.wait()
