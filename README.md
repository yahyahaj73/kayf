# كيف (Kayf)

تطبيق محادثة خاص: رسائل وصور وفيديو وصوتيات وقصص ومكالمات، لأندرويد والويب.

جميع الحقوق محفوظة، شف [LICENSE](LICENSE).

## المجلدات

| المجلد | وش فيه |
|---|---|
| `server/` | السيرفر: Node.js + TypeScript + PostgreSQL |
| `app/` | التطبيق: React Native + Expo، ومعه نسخة الويب |
| `crypto/` | مكتبة تشفير Rust مبنية على vodozemac |
| `.github/workflows/` | البناء، يدوي فقط |

## التشغيل محلياً

```bash
cp .env.example .env       # عبّ القيم، ولا ترفع هذا الملف أبداً
docker compose up -d --build
docker compose exec server npm run create-owner

cd app && npm install
EXPO_PUBLIC_API_URL=http://localhost:4000 npm start
```

## الاختبارات

على قاعدة بيانات تجريبية فقط، لأنها تنشئ حسابات:

```bash
cd server && npm run build && npm run smoke
```

باقي الاختبارات في `server/package.json` وأسماؤها تبدأ بـ `test:`.

## الأسرار

ولا سر داخل المستودع. أسرار البناء في GitHub Secrets، وأسرار السيرفر في إعدادات الاستضافة.
