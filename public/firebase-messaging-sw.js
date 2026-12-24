/* Background Notification Handler for MUZAMMIL COLLECTION Web Push (Mandatory Bilingual: English top, Urdu underneath) */
const URDU_RE = /[\u0600-\u06FF]/;

function toBilingualLines(primary, secondary, fallbackEn, fallbackUr) {
  const p = String(primary || '').trim();
  const s = String(secondary || '').trim();
  let en = '';
  let ur = '';

  if (p && p.includes('\n')) {
    const parts = p.split('\n').map((x) => x.trim()).filter(Boolean);
    en = parts.filter((x) => !URDU_RE.test(x)).join(' — ');
    ur = parts.filter((x) => URDU_RE.test(x)).join(' — ');
  } else if (p && s) {
    if (URDU_RE.test(p) && !URDU_RE.test(s)) {
      en = s;
      ur = p;
    } else {
      en = URDU_RE.test(p) ? fallbackEn : p;
      ur = URDU_RE.test(s) ? s : fallbackUr;
    }
  } else if (p) {
    if (URDU_RE.test(p)) {
      en = fallbackEn;
      ur = p;
    } else {
      en = p;
      ur = fallbackUr;
    }
  } else if (s) {
    if (URDU_RE.test(s)) {
      en = fallbackEn;
      ur = s;
    } else {
      en = s;
      ur = fallbackUr;
    }
  }

  const finalEn = en || fallbackEn;
  const finalUr = ur && URDU_RE.test(ur) ? ur : fallbackUr;
  return finalEn + '\n' + finalUr;
}

self.addEventListener('push', function (event) {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { notification: { title: 'MUZAMMIL COLLECTION', body: event.data ? event.data.text() : '' } };
  }
  const notif = data.notification || {};
  const payloadData = data.data || {};
  const title = toBilingualLines(
    payloadData.titleEn || notif.title,
    payloadData.titleUr,
    'MUZAMMIL COLLECTION Alert',
    'مزمل کلیکشن کی نئی اطلاع'
  );
  const body = toBilingualLines(
    payloadData.messageEn || notif.body,
    payloadData.messageUr,
    'New update on your account or shop.',
    'آپ کے اکاؤنٹ یا دکان کی نئی اپڈیٹ موجود ہے۔'
  );
  const options = {
    body: body,
    icon: '/logo-192.webp',
    badge: '/logo-192.webp',
    dir: 'auto',
    data: payloadData,
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var targetUrl = '/';
  try {
    var rawUrl = event.notification.data && event.notification.data.url;
    if (typeof rawUrl === 'string' && rawUrl.startsWith('/') && !rawUrl.startsWith('//')) {
      targetUrl = rawUrl;
    }
  } catch {}
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i];
        if ('focus' in client) {
          if (targetUrl !== '/' && 'navigate' in client) {
            client.navigate(targetUrl).catch(function () {});
          }
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
