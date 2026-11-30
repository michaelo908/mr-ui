import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { advance, auditAdmin, requireAuditEnvironment } from "@/lib/audit/server";
import { deliverReaderAudit } from "@/lib/audit/delivery";
import { checkAuditBudgetAlerts } from "@/lib/audit/budget-alerts";
export const maxDuration = 300;
export async function POST(req:Request){
 try {
  requireAuditEnvironment();
  const expected=process.env.MR_API_KEY;const supplied=req.headers.get("x-api-key");
  if(!expected||!supplied||Buffer.byteLength(expected)!==Buffer.byteLength(supplied)||!timingSafeEqual(Buffer.from(expected),Buffer.from(supplied)))return NextResponse.json({error:"Not authorised"},{status:401});
  try { await checkAuditBudgetAlerts(); } catch { console.warn("Reader Side budget alert check failed."); }
  const now=new Date().toISOString();
  const {data,error}=await auditAdmin().from("reader_audits").select("*").or(`status.eq.queued,and(status.eq.running,lease_until.lt.${now})`).order("updated_at").limit(1).maybeSingle();
  if(error)throw new Error("Audit queue is unavailable.");
  if(!data){
   const mode=process.env.AUDIT_DELIVERY_MODE;
   if(mode!=="live" && !(mode==="test" && process.env.AUDIT_DELIVERY_TEST_ENABLED==="true" && process.env.AUDIT_DELIVERY_TEST_AUDIT_ID))return NextResponse.json({worked:false});
   if(!process.env.RESEND_API_KEY || !process.env.NEXT_PUBLIC_APP_URL || (mode==="live" && !process.env.STRIPE_SECRET_KEY?.startsWith("sk_live_")))return NextResponse.json({worked:false});
   const retryBefore=new Date(Date.now()-5*60*1000).toISOString();
   let query=auditAdmin().from("reader_audit_deliveries").select("audit_id").lt("attempts",5).or(`and(status.eq.pending,updated_at.lt.${retryBefore}),and(status.eq.sending,lease_until.lt.${now})`).order("updated_at").limit(1);
   if(mode==="test")query=query.eq("audit_id",process.env.AUDIT_DELIVERY_TEST_AUDIT_ID!);
   const {data:delivery,error:deliveryError}=await query.maybeSingle();
   if(deliveryError)throw new Error("Audit delivery queue is unavailable.");
   if(!delivery)return NextResponse.json({worked:false});
   const {data:audit,error:auditError}=await auditAdmin().from("reader_audits").select("*").eq("id",delivery.audit_id).single();
   if(auditError)throw new Error("Could not find the audit for delivery.");
   try { await deliverReaderAudit(audit); } catch { console.warn("Reader Side report delivery will need retry."); }
   return NextResponse.json({worked:false});
  }
  await advance(data);
  const { data: completed, error: completedError } = await auditAdmin().from("reader_audits").select("*").eq("id", data.id).single();
  if (completedError) throw new Error("Could not check the completed audit.");
  if (completed.status === "completed") {
   try { await deliverReaderAudit(completed); } catch { console.warn("Reader Side report delivery will need retry."); }
  }
  return NextResponse.json({worked:true});
 }catch{return NextResponse.json({error:"Audit worker is temporarily unavailable."},{status:503});}
}
