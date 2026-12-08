"use client";

import { useEffect, useState } from "react";
import { emitSignal, initializeSignalIdentity, signalHeaders } from "@/lib/signals/client";

export default function MindReadingGuide() {
  const [firstName, setFirstName] = useState("");
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  const [guideUrl, setGuideUrl] = useState("");
  useEffect(() => { emitSignal("guide.viewed", "acquisition"); }, []);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "sending") return;
    setStatus("sending"); setError("");
    try {
      const response = await fetch("/api/acquisition/mind-reading-guide", { method: "POST", headers: { "Content-Type": "application/json", ...signalHeaders("acquisition") }, body: JSON.stringify({ firstName, email, consent: true, ...initializeSignalIdentity() }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Please try again.");
      setGuideUrl(result.guideUrl);
      setStatus("sent");
    } catch (err) { setError(err instanceof Error ? err.message : "Please try again."); setStatus("idle"); }
  }
  return <main style={{minHeight:"100vh",background:"#141812",color:"#f1efe6",padding:"64px 24px",fontFamily:"Arial, sans-serif"}}>
    <div style={{maxWidth:620,margin:"0 auto"}}>
      <p style={{color:"#dafa70",letterSpacing:".18em",fontSize:13}}>READER SIDE · FREE GUIDE</p>
      <h1 style={{fontFamily:"Georgia, serif",fontSize:"clamp(36px, 6vw, 58px)",fontWeight:400,lineHeight:1.1}}>7 Mind-Reading Tricks for Landing Pages</h1>
      <p style={{fontSize:19,lineHeight:1.6}}>See your page through your visitor’s eyes. Discover seven practical ways to find what might be holding their attention—or sending them away.</p>
      {status === "sent" ? <section aria-live="polite"><h2>Check your inbox</h2><p>Your guide is on its way by email. You can also open it here now:</p><p><a onClick={() => emitSignal("guide.download_clicked", "acquisition")} href={guideUrl} target="_blank" rel="noreferrer" style={{display:"inline-block",background:"#dafa70",color:"#15180f",fontWeight:700,borderRadius:30,padding:"15px 24px",textDecoration:"none"}}>Open your free guide</a></p><p>If the email doesn’t arrive shortly, check your spam folder.</p><p>Curious what Reader Side might find on your own page? <a onClick={() => emitSignal("guide.audit_clicked", "acquisition")} style={{color:"#dafa70"}} href="https://www.multirrupt.ai/reader-side">Explore the $5 Discovery Audit.</a></p></section> :
      <form onSubmit={submit} style={{border:"1px solid #566047",background:"#1b211a",padding:24,marginTop:32}}>
        <img src="/mind-reading-guide-cover.jpg" alt="Cover of 7 Mind-Reading Tricks for Landing Pages" width={848} height={1200} style={{display:"block",width:"100%",maxWidth:300,height:"auto",margin:"0 auto 28px",border:"1px solid #566047",boxShadow:"0 12px 30px rgba(0,0,0,.3)"}} />
        <h2 style={{fontFamily:"Georgia, serif",fontWeight:400,fontSize:28}}>Get your free guide</h2>
        <label htmlFor="name">First name</label><input id="name" autoComplete="given-name" required maxLength={60} value={firstName} onChange={e=>setFirstName(e.target.value)} style={{display:"block",width:"100%",padding:14,margin:"8px 0 20px",background:"#111",color:"white",border:"1px solid #777",borderRadius:5}} />
        <label htmlFor="email">Email address</label><input id="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} style={{display:"block",width:"100%",padding:14,margin:"8px 0 20px",background:"#111",color:"white",border:"1px solid #777",borderRadius:5}} />
        <p style={{lineHeight:1.5,color:"#d4d5cc",fontSize:15}}>By selecting Send me the guide, you agree to receive occasional Reader Side ideas, examples and offers by email. Unsubscribe anytime.</p>
        {error && <p role="alert" style={{color:"#ffb8a8"}}>{error}</p>}
        <button disabled={status === "sending"} style={{background:"#dafa70",color:"#15180f",fontWeight:700,border:0,borderRadius:30,padding:"15px 24px",cursor:"pointer"}}>{status === "sending" ? "Sending…" : "Send me the guide"}</button>
      </form>}
      <p style={{fontSize:12,letterSpacing:".1em",marginTop:40,color:"#a6aaa1"}}>POWERED BY MULTIRRUPT</p>
    </div>
  </main>;
}
