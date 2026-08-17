# Whatsapp to Telegram channel forwarder

Watches one specific WhatsApp group and saves every image posted there. Ignores chat history — only reacts to new messages that arrive while the bot is running.

## Setup

```bash
npm install
node index.js
```

Scan the printed QR code with WhatsApp: **Settings → Linked Devices → Link a device**.

## Finding your group's JID

Group JIDs look like `120363012345678901@g.us`. If you don't know yours yet:

1. Leave `TARGET_GROUP_JID` empty in `index.js`.
2. Run the bot and send any message in the group.
3. The console will print `Saw a message in group <jid>`.
4. Copy that JID into `TARGET_GROUP_JID` in `index.js` and restart.

## Notes

- `auth_info/` stores your session after the first successful login — don't commit it, it's equivalent to being logged into your WhatsApp account.
- `downloaded-images/` is where incoming images get saved, named `<timestamp>_<messageId>.<ext>`.
- `syncFullHistory: false` and filtering on `type === 'notify'` in `messages.upsert` together ensure old messages are never processed — only live traffic.
- Handles images sent as view-once or inside disappearing-message wrappers too.
- If you ever get logged out (`connection.update` reports `loggedOut`), delete `auth_info/` and re-scan the QR code.
