// Short-lived invitation and credentials exclusively for an in-memory preview.
const {randomBytes}=require('node:crypto');
const invite=randomBytes(10).toString('hex').toUpperCase();
async function signup(page){
 if(new URL(page.url()).hostname!=='127.0.0.1')throw Error('Loopback preview only');
 const gate=page.locator('#tb-sync'),pass=randomBytes(12).toString('hex');
 const click=name=>gate.getByRole('button',{name,exact:true}).click();
 const fill=(label,value)=>gate.getByLabel(label,{exact:true}).fill(value);
 await click('注册');
 await fill('用户名','旅人'+randomBytes(6).toString('hex'));
 await fill('密码',pass);await fill('确认密码',pass);await fill('注册邀请码',invite);
 await click('注册并登录');await click('我已保存，继续');
 await page.waitForFunction(()=>window.TripSync&&window.PWAStore);
}
module.exports={signup,invite};
