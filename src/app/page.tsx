"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

type Source = { title: string; page: number | null; category: string | null };
type Message = { role: "user" | "assistant"; content: string; sources?: Source[] };
type LibraryDocument = { id: string; title: string; category: string; fileType: "pdf" | "xlsx"; url: string; downloadUrl: string };

async function loadQuota() {
  const response = await fetch("/api/chat/quota", { cache: "no-store" });
  if (!response.ok) throw new Error("Quota unavailable");
  const data = await response.json();
  return Number(data.remaining);
}

const suggestions = [
  "מה אפשר להביא לקבלת שבת בכיתה?",
  "איזה כיבוד מתאים לילד עם צליאק?",
  "רעיונות לקופסת ארוחת בוקר",
];

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [quotaReached, setQuotaReached] = useState(false);
  const [quotaRemaining, setQuotaRemaining] = useState<number | null>(null);
  const [documents, setDocuments] = useState<LibraryDocument[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState(true);
  const [documentsError, setDocumentsError] = useState("");
  const [documentFilter, setDocumentFilter] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadQuota().then(setQuotaRemaining).catch(() => setQuotaRemaining(null));
    fetch("/api/documents")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "לא ניתן לטעון מסמכים.");
        setDocuments(data.documents || []);
      })
      .catch((caught) => setDocumentsError(caught instanceof Error ? caught.message : "לא ניתן לטעון מסמכים."))
      .finally(() => setDocumentsLoading(false));
  }, []);

  async function sendMessage(value: string) {
    const text = value.trim();
    if (!text || pending) return;
    setQuestion("");
    setError("");
    setQuotaReached(false);
    setMessages((current) => [...current, { role: "user", content: text }]);
    setPending(true);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 429 || response.status === 503) setQuotaReached(true);
        throw new Error(data.error || "לא הצלחתי להשלים את הבקשה.");
      }
      setMessages((current) => [...current, { role: "assistant", content: data.answer, sources: data.sources }]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "התרחשה שגיאה. נסו שוב.");
    } finally {
      setPending(false);
      loadQuota().then(setQuotaRemaining).catch(() => setQuotaRemaining(null));
      window.setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), 20);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(question);
  }

  return (
    <main className="page-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="תזונה ביחד, לדף הבית">
          <span className="brand-mark" aria-hidden="true">ת</span>
          <span><strong>תזונה ביחד</strong><small>קהילת בית הספר לאה גולדברג</small></span>
        </a>
        <div className="topbar-actions"><a className="library-link" href="#documents">ספריית מסמכים ↓</a><div className="school-pill"><span className="status-dot" /> מידע מתוך מסמכי בית הספר</div></div>
      </header>

      <section className="hero" id="top">
        <div className="hero-copy">
          <div className="eyebrow"><span>✳</span> פשוט למצוא תשובה</div>
          <h1>אוכלים טוב,<br /><em>מרגישים טוב.</em></h1>
          <p>כל ההמלצות, הרעיונות והמידע התזונתי של בית הספר — במקום אחד, בשיחה פשוטה.</p>
          <div className="hero-note"><span className="note-icon">✦</span><span>שואלים בעברית, מקבלים תשובה עם המקור.</span></div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="sun-shape" />
          <div className="plant plant-one">❋</div><div className="plant plant-two">✿</div>
          <div className="bowl"><span className="fruit fruit-a" /><span className="fruit fruit-b" /><span className="fruit fruit-c" /><span className="leaf leaf-a" /><span className="leaf leaf-b" /></div>
          <div className="art-caption">בחירות קטנות,<br />הרגלים טובים <span>♡</span></div>
        </div>
      </section>

      <div className={`quota-strip ${quotaRemaining === 0 ? "quota-empty" : ""}`} aria-live="polite">
        <span className="quota-symbol" aria-hidden="true">↗</span>
        <span className="quota-copy"><strong>{quotaRemaining === null ? "בודק/ת את המכסה" : quotaRemaining === 0 ? "המכסה היומית נוצלה" : `${quotaRemaining} שאילתות נותרו היום`}</strong><small>המכסה משותפת לכל האתר ומתאפסת מדי יום</small></span>
        <span className="quota-number">{quotaRemaining === null ? "—" : quotaRemaining}<small>מתוך 80</small></span>
      </div>

      <section className="chat-card" aria-label="צ׳אט תזונה">
        <div className="chat-heading">
          <div className="assistant-avatar">✳</div>
          <div><h2>איך אפשר לעזור?</h2><p>העוזר התזונתי של בית הספר</p></div>
          <span className="online-label"><i /> זמין לשאלות</span>
        </div>

        <div className="conversation" aria-live="polite">
          {messages.length === 0 ? (
            <div className="welcome">
              <div className="welcome-bubble"><span className="spark">✧</span><div><strong>היי, נעים להכיר!</strong><p>אני כאן כדי לעזור לכם למצוא מידע ורעיונות מתוך חומרי בית הספר. מה תרצו לדעת?</p></div></div>
              <p className="suggestion-label">אפשר להתחיל מאחת השאלות האלה</p>
              <div className="suggestions">{suggestions.map((item) => <button key={item} type="button" onClick={() => void sendMessage(item)}>{item}<span>←</span></button>)}</div>
            </div>
          ) : (
            <div className="message-list">
              {messages.map((message, index) => <article className={`message ${message.role}`} key={`${index}-${message.role}`}>
                {message.role === "assistant" && <span className="mini-avatar">✳</span>}
                <div className="message-content"><p>{message.content}</p>
                  {message.sources?.length ? <div className="sources"><span>מקורות</span>{message.sources.map((source, sourceIndex) => <div className="source-chip" key={`${source.title}-${sourceIndex}`}><b>{sourceIndex + 1}</b>{source.title}{source.page ? ` · עמ׳ ${source.page}` : ""}</div>)}</div> : null}
                </div>
              </article>)}
              {pending && <div className="message assistant"><span className="mini-avatar">✳</span><div className="typing"><i /><i /><i /><span>מחפש/ת במסמכים...</span></div></div>}
              <div ref={endRef} />
            </div>
          )}
          {error && <div className="error-banner" role="alert">{error}{quotaReached && <a href="#documents">למסמכים ולמדריכים ←</a>}</div>}
        </div>

        <form className="composer" onSubmit={submit}>
          <input aria-label="כתבו את השאלה שלכם" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="כתבו כאן את השאלה שלכם..." maxLength={1000} disabled={pending} />
          <button type="submit" aria-label="שליחת שאלה" disabled={!question.trim() || pending}><span>שליחה</span><b>←</b></button>
        </form>
        <p className="disclaimer">המידע כללי ומבוסס על מסמכי בית הספר. לשאלות רפואיות אישיות, פנו לאיש מקצוע.</p>
      </section>
      <section className="library-card" id="documents" aria-label="ספריית מסמכים">
        <div className="library-heading"><div><span className="library-eyebrow">תמיד זמינים לכם</span><h2>ספריית המסמכים</h2><p>אפשר לעיין במדריכים ובקבצי המקור גם בלי להשתמש בצ׳אט.</p></div><div className="library-count">{documents.length || "—"}<small>מסמכים</small></div></div>
        <label className="library-search"><span aria-hidden="true">⌕</span><input aria-label="חיפוש במסמכים" value={documentFilter} onChange={(event) => setDocumentFilter(event.target.value)} placeholder="חיפוש לפי שם או נושא" /></label>
        {documentsLoading ? <div className="library-state">טוען את המסמכים...</div> : documentsError ? <div className="library-state error-text">{documentsError}</div> : (() => {
          const filtered = documents.filter((document) => `${document.title} ${document.category}`.toLocaleLowerCase("he").includes(documentFilter.trim().toLocaleLowerCase("he")));
          return filtered.length ? <div className="document-grid">{filtered.map((document) => <div className="document-card" key={document.id}>
            <a className="document-main-link" href={document.url} target="_blank" rel="noreferrer">
              <span className={`file-icon ${document.fileType}`}>{document.fileType === "pdf" ? "PDF" : "XLS"}</span>
              <span className="document-info"><strong>{document.title}</strong><small>{document.category}</small></span>
            </a>
            <a className="download-mark" href={document.downloadUrl} download={document.title} aria-label={`הורדת ${document.title}`}>↓</a>
          </div>)}</div> : <div className="library-state">לא נמצאו מסמכים שמתאימים לחיפוש.</div>;
        })()}
      </section>
      <footer>באהבה ובבריאות <span>♡</span> · בית הספר לאה גולדברג</footer>
    </main>
  );
}
