const express = require('express');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const socketIo = require('socket.io');
const webpush = require('web-push');
const bodyParser = require('body-parser');
const cors = require('cors');

const app = express();
const publicDir = path.join(__dirname, 'public');
const vapidKeys = {
  publicKey: 'BG2Uzgml7PACl6MZr6WF7AeagMpfILLoQ4sgzzQ1tpj31AW3hVbgB7mFRy2oE3tlZrsOrdK22j0DN-fCbeR0V2A',
  privateKey: 'HyLPyqGX7JRz01R3cTGo5V-ndwiqvQDaFZqflTxRztE'
};

webpush.setVapidDetails('mailto:bosarev.evgeniy@example.com', vapidKeys.publicKey, vapidKeys.privateKey);

app.use(cors());
app.use(bodyParser.json());
app.use(express.static(publicDir));

let subscriptions = [];
const reminders = new Map();
const ioServers = [];

function broadcast(event, data) {
  ioServers.forEach(io => io.emit(event, data));
}

function sendPush(payload) {
  const body = JSON.stringify(payload);
  subscriptions.forEach(subscription => {
    webpush.sendNotification(subscription, body).catch(error => {
      if (error.statusCode === 404 || error.statusCode === 410) {
        subscriptions = subscriptions.filter(item => item.endpoint !== subscription.endpoint);
      }
    });
  });
}

function scheduleReminder(id, text, reminderTime, title = 'Напоминание') {
  const delay = reminderTime - Date.now();
  if (delay <= 0) {
    return false;
  }
  const oldReminder = reminders.get(id);
  if (oldReminder && oldReminder.timeoutId) {
    clearTimeout(oldReminder.timeoutId);
  }
  const timeoutId = setTimeout(() => {
    sendPush({
      title,
      body: text,
      reminderId: id
    });
    reminders.set(id, {
      timeoutId: null,
      text,
      reminderTime: Date.now(),
      sent: true
    });
  }, delay);
  reminders.set(id, {
    timeoutId,
    text,
    reminderTime,
    sent: false
  });
  return true;
}

function setupSocket(server) {
  const io = socketIo(server, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST']
    }
  });
  ioServers.push(io);
  io.on('connection', socket => {
    socket.on('newTask', task => {
      const text = String(task.text || '').trim();
      if (!text) {
        return;
      }
      const payload = {
        text,
        timestamp: Date.now()
      };
      broadcast('taskAdded', payload);
      sendPush({
        title: 'Новая заметка',
        body: text
      });
    });
    socket.on('newReminder', reminder => {
      const id = Number(reminder.id);
      const text = String(reminder.text || '').trim();
      const reminderTime = Number(reminder.reminderTime);
      if (!id || !text || !reminderTime) {
        return;
      }
      const created = scheduleReminder(id, text, reminderTime);
      if (created) {
        broadcast('reminderAdded', {
          id,
          text,
          reminderTime
        });
      }
    });
  });
}

app.post('/subscribe', (req, res) => {
  const subscription = req.body;
  if (!subscription || !subscription.endpoint) {
    return res.status(400).json({ error: 'Invalid subscription' });
  }
  const exists = subscriptions.some(item => item.endpoint === subscription.endpoint);
  if (!exists) {
    subscriptions.push(subscription);
  }
  res.status(201).json({ message: 'Подписка сохранена' });
});

app.post('/unsubscribe', (req, res) => {
  const endpoint = req.body && req.body.endpoint;
  subscriptions = subscriptions.filter(subscription => subscription.endpoint !== endpoint);
  res.json({ message: 'Подписка удалена' });
});

app.post('/snooze', (req, res) => {
  const reminderId = Number(req.query.reminderId);
  const reminder = reminders.get(reminderId);
  if (!reminder) {
    return res.status(404).json({ error: 'Reminder not found' });
  }
  const reminderTime = Date.now() + 5 * 60 * 1000;
  scheduleReminder(reminderId, reminder.text, reminderTime, 'Отложенное напоминание');
  res.json({ message: 'Reminder snoozed for 5 minutes' });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

const httpServer = http.createServer(app);
setupSocket(httpServer);

httpServer.listen(3001, () => {
  console.log('HTTP сервер запущен: http://localhost:3001');
});

const certPath = path.join(__dirname, 'localhost.pem');
const keyPath = path.join(__dirname, 'localhost-key.pem');

if (fs.existsSync(certPath) && fs.existsSync(keyPath)) {
  const httpsServer = https.createServer({
    cert: fs.readFileSync(certPath),
    key: fs.readFileSync(keyPath)
  }, app);
  setupSocket(httpsServer);
  httpsServer.listen(3443, () => {
    console.log('HTTPS сервер запущен: https://localhost:3443');
  });
}
