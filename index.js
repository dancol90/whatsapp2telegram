const {
  default: makeWASocket,
  useMultiFileAuthState,
  downloadMediaMessage,
  DisconnectReason,
} = require('@whiskeysockets/baileys');
const P = require('pino');
const fs = require('fs');
const path = require('path');

const { TelegramBot } = require('node-telegram-bot-api');

// ---- Configuration -------------------------------------------------------

// The JID of the group you want to watch. Group JIDs end in "@g.us".
// If you don't know it yet, leave this blank, run the bot, send any message
// in the group, and the console will print the JID of every group message
// it sees — copy it from there and paste it in.
const WHATSAPP_GROUP_JID = process.env.WHATSAPP_GROUP_JID || ''; // e.g. '120363012345678901@g.us'

const WHATSAPP_AUTH_DIR = process.env.WHATSAPP_AUTH_DIR || path.join(__dirname, 'auth_info');

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN; // never hardcode this
const TELEGRAM_BOT_CHANNEL = process.env.TELEGRAM_BOT_CHANNEL;
//const TELEGRAM_BOT_USER_ID = process.env.TELEGRAM_BOT_USER_ID;

// ---------------------------------------------------------------------------

let telegrambot = null;

async function startBot() {
  if (!TELEGRAM_BOT_TOKEN)
    throw new Error('TELEGRAM_BOT_TOKEN is not set.');

  if (!TELEGRAM_BOT_CHANNEL)
    throw new Error('TELEGRAM_BOT_CHANNEL is not set.');

  //if (!TELEGRAM_BOT_USER_ID)
  //  throw new Error('TELEGRAM_BOT_USER_ID is not set.');

  if (!telegrambot)
    telegrambot = new TelegramBot(TELEGRAM_BOT_TOKEN, { polling: false });

  // ------------------------------

  const { state, saveCreds } = await useMultiFileAuthState(WHATSAPP_AUTH_DIR);

  const sock = makeWASocket({
    auth: state,
    // We don't need Baileys to print its own QR box; qrcode-terminal below
    // gives us a reliable render across terminals. Keep logger quiet.
    logger: P({ level: 'silent' }),
    printQRInTerminal: false,
    syncFullHistory: false, // don't bother pulling old chat history
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      // Render the QR code manually so we control exactly when/how it shows.
      const qrcode = require('qrcode-terminal');
      qrcode.generate(qr, { small: true });
      console.log('Scan the QR code above with WhatsApp > Linked Devices.');
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = statusCode === DisconnectReason.loggedOut;
      console.log('Connection closed.', loggedOut ? 'Logged out, delete auth_info/ and re-scan.' : 'Exiting');
      if (!loggedOut) startBot();
    } else if (connection === 'open') {
      console.log('Connected to WhatsApp.');
      if (!WHATSAPP_GROUP_JID) {
        console.log('WHATSAPP_GROUP_JID is not set yet.');
        listGroups(sock);
      } else {
        console.log(`Watching group: ${WHATSAPP_GROUP_JID}`);
      }
    }
  });

  // This is the core handler: new messages only.
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    // "notify" = genuinely new messages arriving in real time.
    // ("append"/other types can show up during sync/backfill — we skip those.)
    if (type !== 'notify') return;

    for (const msg of messages) {
      try {
        await handleMessage(sock, msg);
      } catch (err) {
        console.error('Error handling message:', err);
      }
    }
  });
}

async function handleMessage(sock, msg) {
  // Ignore messages we sent ourselves, and anything with no content.
  if (!msg.message || msg.key.fromMe) return;

  const chatJid = msg.key.remoteJid;

  // Helpful while you're figuring out your group's JID: log every group message.
  if (chatJid?.endsWith('@g.us') && !WHATSAPP_GROUP_JID) {
    console.log(`Saw a message in group ${chatJid}`);
  }

  // Only care about our target group.
  if (!WHATSAPP_GROUP_JID || chatJid !== WHATSAPP_GROUP_JID) return;

  // Unwrap ephemeral/view-once wrappers so we can find the real image message.
  let content = msg.message;
  if (content.ephemeralMessage) content = content.ephemeralMessage.message;
  if (content.viewOnceMessage) content = content.viewOnceMessage.message;
  if (content.viewOnceMessageV2) content = content.viewOnceMessageV2.message;

  const imageMessage = content.imageMessage;
  if (!imageMessage) return; // not an image — ignore (text, video, docs, etc.)

  const sender = msg.key.participant || msg.key.remoteJid;
  console.log(`Image received from ${sender} in target group. Downloading...`);

  const buffer = await downloadMediaMessage(
    { ...msg, message: content },
    'buffer',
    {},
    { logger: P({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
  );

  // Forward it to Telegram.
  try {
    console.log('Forwarding image to Telegram.');

    //await telegram.sendImage(buffer, filename, imageMessage.caption);
    await telegrambot.sendPhoto(
      TELEGRAM_BOT_CHANNEL,
      buffer,
      { caption: imageMessage.caption },
      { contentType: imageMessage.mimetype }
    );

    console.log('Forwarded image to Telegram.');
  } catch (err) {
    console.error('Failed to forward image to Telegram:', err.message);
  }
}

// Prints every group this account participates in, with name + JID.
async function listGroups(sock) {
  try {
    const groups = await sock.groupFetchAllParticipating();
    const list = Object.values(groups);

    if (list.length === 0) {
      console.log('No groups found for this account.');
      return;
    }

    console.log(`\nFound ${list.length} group(s):`);
    console.log('----------------------------------------');
    for (const g of list) {
      console.log(`${g.subject}  ->  ${g.id}`);
    }
    console.log('----------------------------------------');
    console.log('Copy the JID of the group you want into WHATSAPP_GROUP_JID and restart.\n');
  } catch (err) {
    console.error('Failed to fetch groups:', err);
  }
}

startBot().catch((err) => console.error('Fatal error starting bot:', err));
