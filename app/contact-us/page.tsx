import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Contact | Multirrupt", description: "Contact Multirrupt in Melbourne, Australia." };

export default function ContactPage() {
  return (
    <main style={{minHeight:"100vh",background:"#090d15",color:"#f1f4fa",fontFamily:"system-ui, sans-serif",padding:"32px 5%"}}>
      <div style={{maxWidth:1080,margin:"0 auto"}}>
        <header style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:20,flexWrap:"wrap",paddingBottom:26,borderBottom:"1px solid #293d55"}}>
          <Link href="/" aria-label="Multirrupt home"><img src="/multirrupt-narrative-intelligence-logo.png" alt="Multirrupt Narrative Intelligence" style={{width:220,maxWidth:"100%",height:"auto"}} /></Link>
          <nav aria-label="Main navigation" style={{display:"flex",gap:20,flexWrap:"wrap",fontSize:14}}>
            <Link style={{color:"#cbd6e4"}} href="/reader-side">Reader Side</Link>
            <Link style={{color:"#cbd6e4"}} href="/multirrupt-answers">Answers</Link>
            <Link style={{color:"#cbd6e4"}} href="/login">Sign in</Link>
          </nav>
        </header>
        <section style={{maxWidth:760,margin:"0 auto",padding:"90px 0 110px"}}>
          <p style={{color:"#8fc6ff",letterSpacing:".18em",textTransform:"uppercase",fontSize:13,fontWeight:700}}>Multirrupt · Narrative Intelligence</p>
          <h1 style={{fontFamily:"Georgia, serif",fontWeight:400,fontSize:"clamp(46px, 7vw, 72px)",lineHeight:1.08,margin:"18px 0 30px"}}>Contact us.</h1>
          <p style={{fontSize:19,lineHeight:1.7,color:"#d8e1ed"}}>Multirrupt is based in Melbourne, Australia.</p>
          <p style={{fontSize:19,lineHeight:1.7,color:"#d8e1ed",marginTop:24}}>For enquiries, including media enquiries, email us at <a href="mailto:info@multirrupt.ai" style={{color:"#8fc6ff"}}>info@multirrupt.ai</a>.</p>
        </section>
        <footer style={{borderTop:"1px solid #293d55",padding:"24px 0",fontSize:14,color:"#9baec2"}}>Multirrupt · Narrative Intelligence</footer>
      </div>
    </main>
  );
}
