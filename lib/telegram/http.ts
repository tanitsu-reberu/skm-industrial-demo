import "server-only";
import { randomUUID,timingSafeEqual } from "node:crypto";
import { TelegramError } from "@/lib/telegram-core/index.mjs";
const origin="https://service-skm.ru";
const headers={"Cache-Control":"private, no-store, no-transform","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff"};
export function telegramJson(data:unknown) {
  const expiry=data && typeof data==="object" && "auth_expires_at" in data ? data.auth_expires_at : undefined;
  return Response.json({ok:true,request_id:randomUUID(),server_time:new Date().toISOString(),data,...(typeof expiry==="string"?{auth_expires_at:expiry}:{})},{headers});
}
export function telegramError(error:unknown) {
  const known=error instanceof TelegramError;
  const code=known?error.code:"UNAVAILABLE",status=known?error.status:503;
  const details=known?error.details:{};
  return Response.json({ok:false,request_id:randomUUID(),server_time:new Date().toISOString(),error:{code,message:code,...details}},{status,headers});
}
export function requireMutationOrigin(request:Request) {
  if(request.headers.get("Origin")!==origin || ![null,"same-origin"].includes(request.headers.get("Sec-Fetch-Site")))throw new TelegramError("FORBIDDEN",403);
}
export function requireProvisionOrigin(request:Request) {
  const expected=process.env.ADMIN_GEO_PROXY_TOKEN,received=request.headers.get("x-skm-geo-token");
  const trusted=typeof expected==="string" && /^[A-Za-z0-9_-]{43}$/.test(expected) && received!==null
    && Buffer.byteLength(received)===Buffer.byteLength(expected) && timingSafeEqual(Buffer.from(received),Buffer.from(expected));
  const canonicalHost=(host:string|null)=>host!==null && /^service-skm\.ru(?::443)?$/i.test(host);
  const forwardedHost=request.headers.get("x-forwarded-host");
  // Next's initURL names its loopback listener. Public authority is accepted only
  // through the existing ingress marker, stamped after trusted-peer validation.
  if(!trusted || !canonicalHost(request.headers.get("host")) || (forwardedHost!==null&&!canonicalHost(forwardedHost))
    || request.headers.get("x-forwarded-proto")!=="https" || request.headers.has("Origin") || request.headers.has("Cookie")
    || !/^Bearer [A-Za-z0-9_-]{43}$/.test(request.headers.get("Authorization")??""))throw new TelegramError("FORBIDDEN",403);
}
export async function readBoundedJson(request:Request,keys:string[],max=20480):Promise<Record<string,unknown>> {
  if(request.headers.get("Content-Type")?.split(";")[0].trim()!=="application/json")throw new TelegramError("VALIDATION_ERROR",422);
  const declared=Number(request.headers.get("Content-Length")??0);if(!Number.isFinite(declared)||declared>max)throw new TelegramError("VALIDATION_ERROR",422);
  const reader=request.body?.getReader();let total=0;const chunks:Uint8Array[]=[];
  try {
    if(reader)for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel();throw new TelegramError("VALIDATION_ERROR",422);}chunks.push(value);}
    const parsed:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
    if(!parsed||typeof parsed!=="object"||Array.isArray(parsed)||Object.keys(parsed).some(key=>!keys.includes(key))||keys.some(key=>!Object.hasOwn(parsed,key)))throw new Error();
    return parsed as Record<string,unknown>;
  }catch(error){if(error instanceof TelegramError)throw error;throw new TelegramError("VALIDATION_ERROR",422);}
  finally{reader?.releaseLock();}
}
export async function withTelegramRoute(run:()=>Promise<unknown>) {try{return telegramJson(await run());}catch(error){return telegramError(error);}}
export function rejectPreflight(){return telegramError(new TelegramError("FORBIDDEN",403));}
