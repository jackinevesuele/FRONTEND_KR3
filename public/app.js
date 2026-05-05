const API_URL = window.location.origin;
const VAPID_PUBLIC_KEY = 'BG2Uzgml7PACl6MZr6WF7AeagMpfILLoQ4sgzzQ1tpj31AW3hVbgB7mFRy2oE3tlZrsOrdK22j0DN-fCbeR0V2A';
const contentDiv = document.getElementById('app-content');
const homeBtn = document.getElementById('home-btn');
const aboutBtn = document.getElementById('about-btn');
const enablePushBtn = document.getElementById('enable-push');
const disablePushBtn = document.getElementById('disable-push');
const socket = io(API_URL);

function escapeHtml(value) {
  const div = document.createElement('div');
  div.textContent = value;
  return div.innerHTML;
}

function getNotes() {
  try {
    return JSON.parse(localStorage.getItem('notes') || '[]');
  } catch (error) {
    localStorage.setItem('notes', '[]');
    return [];
  }
}

function saveNotes(notes) {
  localStorage.setItem('notes', JSON.stringify(notes));
}

function setActiveButton(activeId) {
  [homeBtn, aboutBtn].forEach(button => button.classList.remove('active'));
  document.getElementById(activeId).classList.add('active');
}

function showToast(text) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = text;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

async function loadContent(page) {
  try {
    const response = await fetch(`/content/${page}.html`);
    if (!response.ok) {
      throw new Error('Page loading failed');
    }
    contentDiv.innerHTML = await response.text();
    if (page === 'home') {
      initNotes();
    }
  } catch (error) {
    contentDiv.innerHTML = '<section class="card"><h1>Ошибка загрузки страницы</h1><p>Попробуйте обновить приложение.</p></section>';
  }
}

function renderNotes(list) {
  const notes = getNotes();
  if (!notes.length) {
    list.innerHTML = '<li class="note-item">Список пуст</li>';
    return;
  }
  list.innerHTML = notes.map(note => {
    const reminder = note.reminder ? `<div class="note-reminder">Напоминание: ${new Date(note.reminder).toLocaleString()}</div>` : '';
    return `<li class="note-item"><div class="note-text">${escapeHtml(note.text)}</div>${reminder}</li>`;
  }).join('');
}

function addNote(text, reminderTimestamp = null) {
  const notes = getNotes();
  const newNote = {
    id: Date.now(),
    text,
    reminder: reminderTimestamp
  };
  notes.push(newNote);
  saveNotes(notes);
  const list = document.getElementById('notes-list');
  if (list) {
    renderNotes(list);
  }
  if (reminderTimestamp) {
    socket.emit('newReminder', {
      id: newNote.id,
      text,
      reminderTime: reminderTimestamp
    });
  } else {
    socket.emit('newTask', {
      text,
      timestamp: Date.now()
    });
  }
}

function initNotes() {
  const form = document.getElementById('note-form');
  const input = document.getElementById('note-input');
  const reminderForm = document.getElementById('reminder-form');
  const reminderText = document.getElementById('reminder-text');
  const reminderTime = document.getElementById('reminder-time');
  const list = document.getElementById('notes-list');
  renderNotes(list);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    if (text) {
      addNote(text);
      input.value = '';
    }
  });
  reminderForm.addEventListener('submit', event => {
    event.preventDefault();
    const text = reminderText.value.trim();
    const datetime = reminderTime.value;
    if (!text || !datetime) {
      return;
    }
    const timestamp = new Date(datetime).getTime();
    if (timestamp <= Date.now()) {
      alert('Дата напоминания должна быть в будущем');
      return;
    }
    addNote(text, timestamp);
    reminderText.value = '';
    reminderTime.value = '';
  });
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function subscribeToPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    alert('Push-уведомления не поддерживаются');
    return false;
  }
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
    });
  }
  await fetch(`${API_URL}/subscribe`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(subscription)
  });
  return true;
}

async function unsubscribeFromPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return;
  }
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    await fetch(`${API_URL}/unsubscribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ endpoint: subscription.endpoint })
    });
    await subscription.unsubscribe();
  }
}

function setPushButtons(enabled) {
  enablePushBtn.style.display = enabled ? 'none' : 'inline-block';
  disablePushBtn.style.display = enabled ? 'inline-block' : 'none';
}

async function initPushButtons(registration) {
  if (!('PushManager' in window)) {
    enablePushBtn.disabled = true;
    disablePushBtn.disabled = true;
    return;
  }
  const subscription = await registration.pushManager.getSubscription();
  setPushButtons(Boolean(subscription));
  enablePushBtn.addEventListener('click', async () => {
    if (!('Notification' in window)) {
      alert('Уведомления не поддерживаются');
      return;
    }
    if (Notification.permission === 'denied') {
      alert('Уведомления запрещены в настройках браузера');
      return;
    }
    if (Notification.permission === 'default') {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        return;
      }
    }
    const enabled = await subscribeToPush();
    setPushButtons(enabled);
  });
  disablePushBtn.addEventListener('click', async () => {
    await unsubscribeFromPush();
    setPushButtons(false);
  });
}

homeBtn.addEventListener('click', () => {
  setActiveButton('home-btn');
  loadContent('home');
});

aboutBtn.addEventListener('click', () => {
  setActiveButton('about-btn');
  loadContent('about');
});

socket.on('taskAdded', task => {
  showToast(`Новая заметка: ${task.text}`);
});

socket.on('reminderAdded', reminder => {
  showToast(`Напоминание создано: ${reminder.text}`);
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js');
      await initPushButtons(registration);
    } catch (error) {
      showToast('Service Worker не зарегистрирован');
    }
  });
}

loadContent('home');
