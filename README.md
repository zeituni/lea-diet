# תזונה ביחד — לאה גולדברג

אתר Next.js עם צ׳אט בעברית. המידע נשלף ממסמכי בית הספר ב־Supabase, והתשובה מנוסחת על ידי Groq.

## הרצה מקומית דרך Dev Container

צריך Docker Desktop ו־VS Code עם ההרחבה Dev Containers. Node ו־npm ירוצו בתוך המכולה; אין צורך להתקין אותם ב־Windows.

1. פתחו את תיקיית הפרויקט ב־VS Code ובחרו **Dev Containers: Reopen in Container**.
2. בהפעלה הראשונה המכולה מתקינה את התלויות עם `npm install`.
3. צרו `.env.local` מתוך `.env.example`, מלאו את מפתחות Supabase ו־Groq, הריצו את `supabase/schema.sql` ב־SQL Editor של Supabase, ואז הריצו בטרמינל של VS Code:

   ```sh
   npm run ingest
   npm run dev -- --hostname 0.0.0.0
   ```

4. האתר ייפתח בפורט 3000.

## הקמה ופריסה

1. צרו פרויקט Supabase והריצו את `supabase/schema.sql` ב־SQL Editor. אפשר להריץ אותו שוב על הפרויקט הקיים כדי להוסיף את עמודת קובץ המקור.
2. העתיקו את `.env.example` אל `.env.local` ומלאו את הערכים:
   - `NEXT_PUBLIC_SUPABASE_URL` — כתובת פרויקט Supabase.
   - `SUPABASE_SERVICE_ROLE_KEY` — מפתח service role. נשאר בשרת בלבד.
   - `GROQ_API_KEY` — מפתח API של Groq.
   - `GROQ_MODEL` — אופציונלי; ברירת המחדל היא `openai/gpt-oss-120b`.
3. הריצו `npm run ingest` כדי לחלץ ולאנדקס את קובצי PDF ו־XLSX שבתיקיית `docs`. הפקודה יוצרת bucket פרטי בשם `parent-documents`, מעלה אליו את קובצי המקור ומעדכנת את הטקסט לחיפוש. הריצו אותה שוב אחרי הוספת מסמכים.
4. הריצו `npm run dev` לפיתוח מקומי.
5. ב־Vercel הגדירו את אותם משתני סביבה ופרסו את התיקייה כפרויקט Next.js.

## איך הנתונים נשמרים

- קובצי המקור נשמרים בתיקיית `docs` וגם ב־bucket פרטי ב־Supabase Storage. האתר מציג אותם בספרייה דרך קישורי חתימה זמניים, בלי תלות במודל הצ׳אט.
- תהליך האינדוקס שומר ב־Supabase את הטקסט לחיפוש, שם קובץ, קטגוריה, עמוד, hash ונתיב הקובץ.
- `knowledge_chunks` משתמשת בחיפוש טקסטואלי של Postgres (`simple`), ללא שירות embeddings חיצוני.
- API הצ׳אט משתמש ב־service role בצד השרת בלבד ומגביל את כלל האתר ל־80 בקשות ביום כדי להשאיר מרווח מתחת למכסת Groq החינמית.
- לפני קריאה ל־Groq נשמרת reservation נפרדת; `chat_daily_usage` מתעדכנת רק אחרי שהתקבלה תגובת HTTP מ־Groq. אם אין מקורות או שהבקשה לא מצליחה ליצור חיבור, המונה היומי לא גדל.
- הטבלאות `chat_daily_usage` ו־`chat_quota_reservations` אינן שומרות שאלות, תשובות או כתובות IP.

## הערות

- חיפוש טקסטואלי זול ופשוט, אך אינו מבין מילים נרדפות כמו חיפוש סמנטי. אם תוצאות החיפוש לא מספיק טובות, אפשר להוסיף embeddings רב־לשוניים בהמשך.
- האינדוקס מחליף את מקטעי המסמך בכל הרצה, כך שאפשר להריץ אותו שוב אחרי עדכון קובץ.
- אין להעלות את `SUPABASE_SERVICE_ROLE_KEY` או את `GROQ_API_KEY` לקוד לקוח או למאגר Git.
