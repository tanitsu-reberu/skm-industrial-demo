import type {TelegramAdminStatus,TelegramPublicBotIdentity,TelegramProvisionGrant,TelegramSession,TelegramLaunch,TelegramExchange,TelegramRequestList,TelegramRequestDetail,TelegramHistoryPage,TelegramReplyPreview,TelegramReplyJob,TelegramCancelResult} from '../telegram/contracts';
export class TelegramError extends Error {code:string;status:number;details:Record<string,unknown>;constructor(code?:string,status?:number,details?:Record<string,unknown>);}
export interface TelegramContext {owner_id:string;session_id:string;auth_generation:string;token_generation:string;binding_generation:string;}
export interface TelegramAdminContext {admin_id:string;primary_hash:string;panel_hash:string;}
export interface TelegramStore {env:NodeJS.ProcessEnv;now:()=>number;ready():Promise<void>;close():Promise<void>;}
export interface BotApi {close?():void;probe?():Promise<{status:number;tls_verified:boolean}>;call(method:string,payload:Record<string,unknown>,options?:{signal?:AbortSignal}):Promise<unknown>;}
export function createTelegramStore(options?:{env?:NodeJS.ProcessEnv}):TelegramStore;
export function getPublicBotIdentity(store:TelegramStore):Promise<TelegramPublicBotIdentity|null>;
export function getAdminTelegramStatus(store:TelegramStore,context:TelegramAdminContext):Promise<TelegramAdminStatus>;
export function createAdminCsrfToken(store:TelegramStore,context:TelegramAdminContext):Promise<{csrf_token:string;csrf_expires_at:string}>;
export function verifyAdminCsrfToken(store:TelegramStore,context:TelegramAdminContext,token:string):Promise<void>;
export function createProvisionGrant(store:TelegramStore,context:TelegramAdminContext,input:Record<string,unknown>):Promise<TelegramProvisionGrant>;
export function provisionBotToken(store:TelegramStore,grant:string,input:Record<string,unknown>):Promise<{state:string;request_id:string}>;
export function readProvisionReceipt(store:TelegramStore,grant:string,id:string):Promise<{state:string;request_id:string}>;
export function checkBotIdentity(store:TelegramStore,context:TelegramAdminContext,input:Record<string,unknown>,factory:(config:Record<string,unknown>)=>BotApi|Promise<BotApi>):Promise<TelegramAdminStatus>;
export function startEnrollment(store:TelegramStore,context:TelegramAdminContext,input:Record<string,unknown>):Promise<{status:TelegramAdminStatus;enrollment:unknown;start_url:string}>;
export function confirmEnrollment(store:TelegramStore,context:TelegramAdminContext,input:Record<string,unknown>):Promise<TelegramAdminStatus>;
export function cancelEnrollment(store:TelegramStore,context:TelegramAdminContext,input:Record<string,unknown>):Promise<TelegramAdminStatus>;
export function enableTelegram(store:TelegramStore,context:TelegramAdminContext,input:Record<string,unknown>):Promise<TelegramAdminStatus>;
export function disableTelegram(store:TelegramStore,context:TelegramAdminContext,input:Record<string,unknown>):Promise<TelegramAdminStatus>;
export function reserveMiniLaunch(store:TelegramStore,input:Record<string,unknown>):Promise<TelegramLaunch>;
export function exchangeMiniLaunch(store:TelegramStore,input:Record<string,unknown>):Promise<TelegramExchange>;
export function contextFromBearer(store:TelegramStore,bearer:string,allowExpired?:boolean):Promise<TelegramContext>;
export function getMiniSession(store:TelegramStore,context:TelegramContext):Promise<TelegramSession>;
export function requireTelegramAuthorization(store:TelegramStore,context:TelegramContext):Promise<TelegramContext & {auth_expires_at:string}>;
export function logoutTelegram(store:TelegramStore,context:TelegramContext):Promise<{revoked:true}>;
export function listRequests(store:TelegramStore,context:TelegramContext,input:Record<string,unknown>):Promise<TelegramRequestList>;
export function getRequestDetail(store:TelegramStore,context:TelegramContext,id:string):Promise<TelegramRequestDetail>;
export function getRequestHistory(store:TelegramStore,context:TelegramContext,id:string,input:Record<string,unknown>):Promise<TelegramHistoryPage>;
export function acknowledgeRequestView(store:TelegramStore,context:TelegramContext,id:string,input:Record<string,unknown>):Promise<unknown>;
export function previewReply(store:TelegramStore,context:TelegramContext,id:string,input:Record<string,unknown>):Promise<TelegramReplyPreview>;
export function confirmReply(store:TelegramStore,context:TelegramContext,id:string,input:Record<string,unknown>):Promise<TelegramReplyJob>;
export function cancelReply(store:TelegramStore,context:TelegramContext,id:string):Promise<TelegramCancelResult>;
export function getReplyJob(store:TelegramStore,context:TelegramContext,id:string):Promise<TelegramReplyJob>;
export function createBotApi(store:TelegramStore,config:Record<string,unknown>,options?:{transport?:TelegramTransport;testBaseUrl?:string;egressTransportFactory?:(options:{privateKey:Buffer})=>Promise<TelegramTransport>}):BotApi;

export function verifyPendingEgress(store:TelegramStore,options?:{context?:TelegramAdminContext;signal?:AbortSignal;transportFactory?:(identity:Record<string,unknown>)=>Promise<{probe(options?:{signal?:AbortSignal}):Promise<{status:number;tls_verified:boolean}>;close():void}>}):Promise<{ready:boolean}>;

export interface TelegramTransport {
 (request:{url:URL;body:Buffer;signal?:AbortSignal;timeout:number}):Promise<{ok:boolean;result?:unknown;error_code?:number;parameters?:{retry_after?:number}}>;
 close?():void;
 probe?(options?:{signal?:AbortSignal}):Promise<{status:number;tls_verified:boolean}>;
}
export function readTelegramConfig(store:TelegramStore):Promise<Record<string,unknown>>;
export function readTelegramReadiness(store:TelegramStore):Promise<TelegramAdminStatus['readiness']>;
export function createBotAuthChallenge(store:TelegramStore,identity:{user_id:string;chat_id:string}):Promise<Record<string,unknown>>;
export function assessBotAuthChallenge(store:TelegramStore,input:Record<string,unknown>):Promise<Record<string,unknown>>;
export function runTelegramWorker(store:TelegramStore,options?:{signal?:AbortSignal;apiFactory?:(config:Record<string,unknown>)=>BotApi|Promise<BotApi>}):Promise<void>;
export function stopOptionalWorker(child:import('node:child_process').ChildProcess|undefined,options?:{graceMs?:number;killWaitMs?:number}):Promise<{exited:boolean;forced:boolean}>;
export function runTelegramMaintenance(store:TelegramStore,options?:{limit?:number}):Promise<Record<string,number>>;
export interface TelegramSecurityCheckpoint {version:1;installation_id:string;auth_generation:string;locked_until:string|null;last_effective_now:string;}
export function exportSecurityCheckpoint(store:TelegramStore):Promise<TelegramSecurityCheckpoint>;
export function applyRestoreContainment(store:TelegramStore,checkpoint?:TelegramSecurityCheckpoint|null):Promise<{disabled:boolean;checkpoint_applied:boolean;quarantined:boolean}>;
