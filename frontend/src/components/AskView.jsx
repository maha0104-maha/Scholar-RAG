import { useState } from "react";
import AnswerCard from "./AnswerCard.jsx";

const EXAMPLES = ["What is the main contribution?", "How does the method work?", "What are the key results and numbers?", "What limitations are mentioned?"];

export default function AskView({ answers, busy, onAsk, onNewChat, onProcess, rerank, onRerank }) {
  const [question, setQuestion] = useState("");
  const send = async (text) => {
    if (!text.trim() || busy) return;
    setQuestion(text);
    if (await onAsk(text.trim())) setQuestion("");
  };
  return (
    <section>
      {answers.length === 0 && (
        <div className="hero">
          <h1>Ask your papers</h1>
          <p>Answers come only from your PDFs, with citations. Ask follow-up questions too. Tick documents on the left to narrow the search.</p>
          <div className="chips">{EXAMPLES.map((e) => <button key={e} onClick={() => send(e)}>{e}</button>)}</div>
        </div>
      )}
      {answers.map((a) => <AnswerCard key={a.id} result={a} onProcess={onProcess} />)}
      <div className="composer-wrap">
        <form className="composer" onSubmit={(e) => { e.preventDefault(); send(question); }}>
          <textarea id="question" rows={2} value={question} onChange={(e) => setQuestion(e.target.value)}
            placeholder={answers.length ? "Ask a follow-up…" : "Ask a question…  (Enter to send)"}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(question); } }} />
          <button className="primary" disabled={busy}>{busy ? "Working…" : "Ask"}</button>
        </form>
        <div className="composer-opts">
          <label><input type="checkbox" checked={rerank} onChange={(e) => onRerank(e.target.checked)} /> Rerank results (see before / after in RAG process)</label>
          {answers.length > 0 && <button className="link" onClick={onNewChat}>New chat</button>}
        </div>
      </div>
    </section>
  );
}
