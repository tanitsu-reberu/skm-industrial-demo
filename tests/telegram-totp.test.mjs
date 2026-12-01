import test from 'node:test';
import assert from 'node:assert/strict';
import { authenticatorCode,assessTotpCode,resolveAdminTotpSecret } from '../lib/server-totp.mjs';
test('current and historical TOTP assessment is neutral for valid collision/replay',()=>{
 const key='A'.repeat(32),step=59934611;
 assert.equal(authenticatorCode(key,step-1),'435763');assert.equal(authenticatorCode(key,step+1),'435763');
 assert.notEqual(assessTotpCode(key,'435763',step*30000).kind,'wrong_numeric');
 const unique=59934000,code=authenticatorCode(key,unique);
 assert.deepEqual(assessTotpCode(key,code,unique*30000),{kind:'accepted',step:unique});
 assert.equal(assessTotpCode(key,code,unique*30000,[unique]).kind,'recognized_replay');
 assert.equal(assessTotpCode(key,code,(unique+5)*30000).kind,'recognized_expired_code');
 assert.equal(assessTotpCode(key,code,(unique+100)*30000,[unique]).kind,'recognized_replay');
 assert.equal(assessTotpCode(key,'bad',unique*30000).kind,'invalid_format');
 assert.equal(resolveAdminTotpSecret('x',{ADMIN_TOTP_SECRETS:'broken'}),null);
});
