
(() => {
'use strict';

const APP_VERSION=2, VAULT_KEY='homeLoanVaultV2', PBKDF2_ITERATIONS=350000, AUTO_LOCK_MS=5*60*1000;
const app=document.getElementById('app');
let sessionKey=null, sessionSalt=null, data=null, activeTab='dashboard', lockTimer=null;

if('serviceWorker' in navigator){
  window.addEventListener('load',()=>navigator.serviceWorker.register('./service-worker.js').catch(()=>{}));
}

const blankData=()=>({
  profile:{
    product:'Home Loan',lender:'',balance:0,originalAmount:0,startDate:'',contractEndDate:'',
    interestRate:0,repaymentAmount:0,repaymentCycle:'Monthly',nextRepaymentDate:'',
    repaymentType:'Principal, interest & fees',offsetBalance:0,fullOffset:true,redrawAvailable:0,
    annualPackageFee:0,packageFeeMonth:9,packageFeeDay:21,feeAddedToLoan:false,amountSavedToDate:0
  },
  interestHistory:[],snapshots:[],
  scenario:{rate:null,monthlyRepayment:null,monthlyExtra:0,offsetBalance:null},
  createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()
});

const enc=new TextEncoder(),dec=new TextDecoder();
function bytesToB64(bytes){let s='';bytes.forEach(b=>s+=String.fromCharCode(b));return btoa(s)}
function b64ToBytes(s){const r=atob(s),o=new Uint8Array(r.length);for(let i=0;i<r.length;i++)o[i]=r.charCodeAt(i);return o}
async function deriveKey(pin,salt){
  const m=await crypto.subtle.importKey('raw',enc.encode(pin),{name:'PBKDF2'},false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:PBKDF2_ITERATIONS,hash:'SHA-256'},m,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function encryptPayload(payload,key,salt){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(JSON.stringify(payload)));
  return {app:'Home Loan Tracker',version:APP_VERSION,kdf:'PBKDF2-SHA256',iterations:PBKDF2_ITERATIONS,cipher:'AES-GCM-256',
    salt:bytesToB64(salt),iv:bytesToB64(iv),ciphertext:bytesToB64(new Uint8Array(cipher)),updatedAt:new Date().toISOString()};
}
async function decryptVault(vault,pin){
  const salt=b64ToBytes(vault.salt),key=await deriveKey(pin,salt);
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:b64ToBytes(vault.iv)},key,b64ToBytes(vault.ciphertext));
  return {payload:JSON.parse(dec.decode(plain)),key,salt};
}
async function saveData(){
  if(!sessionKey||!sessionSalt||!data)return;
  data.updatedAt=new Date().toISOString();
  localStorage.setItem(VAULT_KEY,JSON.stringify(await encryptPayload(data,sessionKey,sessionSalt)));
  bumpLockTimer();
}
const hasVault=()=>!!localStorage.getItem(VAULT_KEY);
const money=v=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD',maximumFractionDigits:2}).format(Number(v||0));
const pct=v=>`${Number(v||0).toFixed(2)}%`;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const attr=esc;
function parseDate(s){if(!s)return null;const d=new Date(`${s}T12:00:00`);return Number.isNaN(d.getTime())?null:d}
function fmtDate(d){return d?new Intl.DateTimeFormat('en-AU',{day:'numeric',month:'short',year:'numeric'}).format(d):'—'}
function isoDate(d){return d.toISOString().slice(0,10)}
function addDays(d,n){const x=new Date(d);x.setDate(x.getDate()+n);return x}
function monthKey(d){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`}
function daysLabel(n){const y=Math.floor(n/365),m=Math.floor((n%365)/30);return [y?`${y}y`:'',m?`${m}m`:''].filter(Boolean).join(' ')||'<1m'}

function simulateDaily(opts){
  let balance=Math.max(0,Number(opts.balance||0));
  const annual=Math.max(0,Number(opts.annualRate||0))/100;
  const payment=Math.max(0,Number(opts.payment||0));
  const extra=Math.max(0,Number(opts.extra||0));
  const offset=Math.max(0,Number(opts.offset||0));
  const annualFee=Math.max(0,Number(opts.fee||0));
  const feeMonth=Number(opts.feeMonth||9),feeDay=Number(opts.feeDay||21);
  const start=opts.startDate?new Date(opts.startDate):new Date();
  const anchor=opts.nextRepaymentDate?parseDate(opts.nextRepaymentDate):null;
  const repayDay=anchor?anchor.getDate():21;
  let nextRepay=anchor&&anchor>start?new Date(anchor):new Date(start.getFullYear(),start.getMonth(),repayDay,12);
  if(nextRepay<=start) nextRepay=new Date(start.getFullYear(),start.getMonth()+1,repayDay,12);

  let accrued=0,totalInterest=0,totalFees=0,totalPaid=0;
  let d=new Date(start),days=0,lastSampleMonth='',rows=[];
  const maxDays=365*60;

  while(balance>0.005 && days<maxDays){
    d=addDays(d,1);days++;
    const interestBase=Math.max(0,balance-offset);
    const dailyInterest=interestBase*annual/365;
    accrued+=dailyInterest; totalInterest+=dailyInterest;

    let feeToday=0;
    if(d.getDate()===feeDay && d.getMonth()+1===feeMonth){
      feeToday=annualFee; totalFees+=feeToday;
      if(opts.feeAddedToLoan) balance+=feeToday;
    }

    if(isoDate(d)===isoDate(nextRepay)){
      balance+=accrued; accrued=0;
      const pay=Math.min(balance,payment+extra);
      balance-=pay; totalPaid+=pay+(opts.feeAddedToLoan?0:feeToday);
      nextRepay=new Date(nextRepay.getFullYear(),nextRepay.getMonth()+1,repayDay,12);
    }

    const mk=monthKey(d);
    if(mk!==lastSampleMonth || balance<=0.005){
      rows.push({date:new Date(d),balance:Math.max(0,balance+accrued)});
      lastSampleMonth=mk;
    }

    if(payment+extra<=0 && annual>0 && days>35)break;
  }
  return {rows,totalInterest,totalFees,totalPaid,paidOff:balance<=0.005,days,finalBalance:balance+accrued};
}

function currentScenario(){
  const p=data.profile,s=data.scenario;
  return {balance:p.balance,annualRate:s.rate??p.interestRate,payment:s.monthlyRepayment??p.repaymentAmount,
    extra:s.monthlyExtra||0,offset:s.offsetBalance??p.offsetBalance,startDate:new Date(),
    nextRepaymentDate:p.nextRepaymentDate,fee:p.annualPackageFee,feeMonth:p.packageFeeMonth,feeDay:p.packageFeeDay,
    feeAddedToLoan:p.feeAddedToLoan};
}
function projection(){
  const sc=currentScenario(),withOffset=simulateDaily(sc),without=simulateDaily({...sc,offset:0});
  return {...withOffset,interestSavedByOffset:Math.max(0,without.totalInterest-withOffset.totalInterest)};
}

function renderChart(rows){
  if(!rows.length)return '<div class="notice">Add a current loan balance and repayment to see a projection.</div>';
  const pts=rows,W=900,H=230,P=30,maxY=Math.max(...pts.map(x=>x.balance),1);
  const path=pts.map((r,i)=>{const x=P+(i/(pts.length-1||1))*(W-2*P),y=H-P-(r.balance/maxY)*(H-2*P);return `${i?'L':'M'}${x.toFixed(1)},${y.toFixed(1)}`}).join(' ');
  return `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Projected loan balance">
    <line x1="${P}" y1="${H-P}" x2="${W-P}" y2="${H-P}" stroke="var(--line)"/>
    <line x1="${P}" y1="${P}" x2="${P}" y2="${H-P}" stroke="var(--line)"/>
    <path d="${path}" fill="none" stroke="var(--accent)" stroke-width="4" stroke-linecap="round"/>
    <text x="${P}" y="${H-8}" class="chart-label">Now</text>
    <text x="${W-P}" y="${H-8}" text-anchor="end" class="chart-label">${fmtDate(pts.at(-1).date)}</text>
    <text x="${P+4}" y="${P+12}" class="chart-label">${money(maxY)}</text></svg></div>`;
}

function login(message=''){
  app.innerHTML=`<div class="login"><div class="login-card">
    <h1>${hasVault()?'Unlock':'Create local vault'}</h1>
    <p>${hasVault()?'Enter your PIN to decrypt your data on this device.':'Choose a PIN. Your financial data is encrypted before it is stored by the web app.'}</p>
    <div class="badges"><span>🔒 AES-GCM</span><span>📱 Device-local data</span><span>📴 Works offline</span><span>🚫 No analytics</span></div>
    <div class="field"><label>PIN ${hasVault()?'':'(6+ digits recommended)'}</label><input id="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="••••••"></div>
    ${!hasVault()?'<div class="field" style="margin-top:10px"><label>Confirm PIN</label><input id="pin2" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="••••••"></div>':''}
    <div class="actions"><button class="btn primary" id="go">${hasVault()?'Unlock':'Create vault'}</button></div>
    ${message?`<div class="error">${esc(message)}</div>`:''}
    <div class="footer-note">Do not send your PIN to ChatGPT or anyone else. Keep an encrypted backup.</div>
  </div></div>`;
  document.getElementById('go').onclick=setupOrUnlock;
  document.getElementById('pin').addEventListener('keydown',e=>{if(e.key==='Enter')setupOrUnlock()});
}
async function setupOrUnlock(){
  const pin=document.getElementById('pin').value;
  if(!/^\d{4,12}$/.test(pin)){login('Use a 4–12 digit PIN. Six or more digits is recommended.');return}
  try{
    if(hasVault()){
      const r=await decryptVault(JSON.parse(localStorage.getItem(VAULT_KEY)),pin);
      data=r.payload;sessionKey=r.key;sessionSalt=r.salt;
    }else{
      if(pin!==document.getElementById('pin2').value){login('The PINs do not match.');return}
      sessionSalt=crypto.getRandomValues(new Uint8Array(16));sessionKey=await deriveKey(pin,sessionSalt);data=blankData();await saveData();
    }
    render();bumpLockTimer();
  }catch(e){login('Could not unlock. Check your PIN or restore an encrypted backup.')}
}
function lock(){sessionKey=null;sessionSalt=null;data=null;if(lockTimer)clearTimeout(lockTimer);login()}
function bumpLockTimer(){if(lockTimer)clearTimeout(lockTimer);lockTimer=setTimeout(lock,AUTO_LOCK_MS)}
['click','keydown','touchstart'].forEach(evt=>document.addEventListener(evt,()=>{if(sessionKey)bumpLockTimer()},{passive:true}));

const tabNames=['dashboard','loan','scenario','history','install','security'];
function shell(content){
  const p=data.profile;
  return `<div class="shell"><div class="topbar"><div class="brand"><h1>Home Loan Tracker</h1><p>${esc(p.product||'Local mortgage model')}</p></div>
  <div class="status"><div class="pill hide-mobile"><span class="dot"></span>Encrypted locally</div><button class="btn" id="lockBtn">Lock</button></div></div>
  <div class="nav">${tabNames.map(t=>`<button data-tab="${t}" class="${activeTab===t?'active':''}">${t[0].toUpperCase()+t.slice(1)}</button>`).join('')}</div>
  ${content}<div class="footer-note">Estimates only. v2 models Westpac-style daily interest on loan balance less offset, with interest posted on the monthly repayment date. Exact bank posting rules and transactions can differ.</div></div>`;
}

function dashboard(){
  const p=data.profile,pr=projection(),payoff=pr.paidOff&&pr.rows.length?pr.rows.at(-1).date:null;
  return shell(`<div class="grid">
    <div class="card"><div class="kicker">Current loan balance</div><div class="value">${money(p.balance)}</div><div class="sub">Original ${money(p.originalAmount)}</div></div>
    <div class="card"><div class="kicker">Offset balance</div><div class="value">${money(p.offsetBalance)}</div><div class="sub">${p.fullOffset?'100% linked offset':'Linked offset'}</div></div>
    <div class="card"><div class="kicker">Interest-bearing balance</div><div class="value">${money(Math.max(0,p.balance-p.offsetBalance))}</div><div class="sub">Using current constant offset</div></div>
    <div class="card wide"><h2 class="section-title">Projected balance</h2>${renderChart(pr.rows)}</div>
    <div class="card"><h2 class="section-title">Projection</h2><div class="rows">
      <div class="row"><div class="label">Payoff</div><div class="num">${pr.paidOff?fmtDate(payoff):'Not reached'}</div></div>
      <div class="row"><div class="label">Time</div><div class="num">${pr.paidOff?daysLabel(pr.days):'—'}</div></div>
      <div class="row"><div class="label">Future interest</div><div class="num">${money(pr.totalInterest)}</div></div>
      <div class="row"><div class="label">Offset saving</div><div class="num good">${money(pr.interestSavedByOffset)}</div></div>
      <div class="row"><div class="label">Future package fees</div><div class="num">${money(pr.totalFees)}</div></div>
    </div></div>
    <div class="card"><div class="kicker">Contracted repayment</div><div class="value">${money(p.repaymentAmount)}</div><div class="sub">Monthly · next ${fmtDate(parseDate(p.nextRepaymentDate))}</div></div>
    <div class="card"><div class="kicker">Current rate</div><div class="value">${pct(p.interestRate)}</div><div class="sub">Scenario ${pct(data.scenario.rate??p.interestRate)}</div></div>
    <div class="card"><div class="kicker">Available redraw</div><div class="value">${money(p.redrawAvailable)}</div><div class="sub">As last entered</div></div>
  </div>`);
}
function field(label,id,value,type='number',step='0.01'){
  return `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="${type}" ${type==='number'?`step="${step}"`:''} value="${attr(value??'')}"></div>`;
}
function loan(){
  const p=data.profile;
  return shell(`<div class="grid"><div class="card full"><h2 class="section-title">Loan details</h2><div class="form-grid">
    ${field('Product / nickname','product',p.product,'text')}${field('Lender','lender',p.lender,'text')}
    ${field('Current balance ($)','balance',p.balance)}${field('Original amount ($)','originalAmount',p.originalAmount)}
    ${field('Interest rate (%)','interestRate',p.interestRate)}${field('Monthly repayment ($)','repaymentAmount',p.repaymentAmount)}
    ${field('Offset balance ($)','offsetBalance',p.offsetBalance)}${field('Available redraw ($)','redrawAvailable',p.redrawAvailable)}
    ${field('Loan start date','startDate',p.startDate,'date')}${field('Contract end date','contractEndDate',p.contractEndDate,'date')}
    ${field('Next repayment date','nextRepaymentDate',p.nextRepaymentDate,'date')}${field('Annual package fee ($)','annualPackageFee',p.annualPackageFee)}
    ${field('Package fee month (1–12)','packageFeeMonth',p.packageFeeMonth,'number','1')}${field('Package fee day','packageFeeDay',p.packageFeeDay,'number','1')}
    ${field('Lender “amount saved to date” ($)','amountSavedToDate',p.amountSavedToDate)}
  </div><div class="actions"><button class="btn primary" id="saveLoan">Save</button>
  <label class="btn" for="starterImport">Import private starter data</label><input id="starterImport" type="file" accept=".json,application/json" hidden></div></div>
  <div class="card full"><div class="notice"><strong>Private starter file:</strong> import it here only after installing the app. Do not upload that file to your web host.</div></div></div>`);
}
function scenario(){
  const p=data.profile,s=data.scenario,pr=projection();
  return shell(`<div class="grid"><div class="card full"><h2 class="section-title">What-if scenario</h2><div class="form-grid">
    ${field('Interest rate (%)','scRate',s.rate??p.interestRate)}${field('Monthly repayment ($)','scRepayment',s.monthlyRepayment??p.repaymentAmount)}
    ${field('Extra each month ($)','scExtra',s.monthlyExtra||0)}${field('Constant offset balance ($)','scOffset',s.offsetBalance??p.offsetBalance)}
  </div><div class="actions"><button class="btn primary" id="saveScenario">Apply</button><button class="btn" id="resetScenario">Reset</button></div></div>
  <div class="card"><div class="kicker">Future interest</div><div class="value">${money(pr.totalInterest)}</div></div>
  <div class="card"><div class="kicker">Estimated payoff</div><div class="value" style="font-size:22px">${pr.paidOff?fmtDate(pr.rows.at(-1).date):'Not reached'}</div></div>
  <div class="card"><div class="kicker">Offset saving vs $0</div><div class="value">${money(pr.interestSavedByOffset)}</div></div>
  <div class="card full">${renderChart(pr.rows)}</div></div>`);
}
function history(){
  const rows=[...(data.snapshots||[])].sort((a,b)=>String(b.date).localeCompare(String(a.date))),ih=data.interestHistory||[];
  return shell(`<div class="grid"><div class="card full"><h2 class="section-title">Add current snapshot</h2><div class="form-grid">
    ${field('Date','snapDate',new Date().toISOString().slice(0,10),'date')}${field('Loan balance ($)','snapBalance',data.profile.balance)}
    ${field('Offset balance ($)','snapOffset',data.profile.offsetBalance)}${field('Interest rate (%)','snapRate',data.profile.interestRate)}
  </div><div class="actions"><button class="btn primary" id="addSnapshot">Save snapshot</button></div></div>
  <div class="card full"><h2 class="section-title">Balance history</h2>${rows.length?`<div style="overflow:auto"><table class="history-table"><thead><tr><th>Date</th><th>Loan</th><th>Offset</th><th>Rate</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.date)}</td><td>${money(r.balance)}</td><td>${money(r.offset)}</td><td>${pct(r.rate)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="notice">No snapshots yet.</div>'}</div>
  <div class="card full"><h2 class="section-title">Interest reported by lender</h2>${ih.length?`<div style="overflow:auto"><table class="history-table"><thead><tr><th>Period</th><th>Interest</th></tr></thead><tbody>${ih.map(r=>`<tr><td>${esc(r.fy)}</td><td>${money(r.amount)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="notice">No lender interest history entered.</div>'}</div></div>`);
}
function install(){
  const standalone=window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone===true;
  return shell(`<div class="grid"><div class="card full"><div class="install-hero"><h2 class="section-title">${standalone?'Installed on Home Screen':'Install on iPhone'}</h2>
    ${standalone?'<div class="notice"><strong>Done.</strong> You are running the standalone Home Screen web app. After the first successful load it can work offline.</div>':
    '<ol><li>Open the hosted app URL in Safari.</li><li>Tap Share.</li><li>Tap <strong>Add to Home Screen</strong>.</li><li>Turn on <strong>Open as Web App</strong> if shown, then tap Add.</li><li>Launch Home Loan from its Home Screen icon.</li></ol>'}
    <div class="notice"><strong>Important:</strong> the installable public app bundle contains no personal mortgage figures. Import your separate private starter JSON only after the app is installed.</div>
  </div></div></div>`);
}
function security(){
  return shell(`<div class="grid"><div class="card full"><h2 class="section-title">Security & backup</h2>
    <div class="notice"><strong>Storage:</strong> live financial data is encrypted in this web app's browser storage. The app uses no analytics or bank connection. The static host receives requests for app files, not your locally stored mortgage data.</div>
    <div class="actions"><button class="btn primary" id="exportVault">Export encrypted backup</button><label class="btn" for="importVault">Restore backup</label><input id="importVault" type="file" accept=".json,application/json" hidden><button class="btn danger" id="deleteVault">Delete local vault</button></div>
    <div class="footer-note">Auto-lock after 5 minutes. This does not protect against malware, an unlocked compromised phone, or someone who knows your PIN.</div>
  </div></div>`);
}

function render(){
  if(!data){login();return}
  const pages={dashboard,loan,scenario,history,install,security};
  app.innerHTML=pages[activeTab]();
  document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{activeTab=b.dataset.tab;render()});
  document.getElementById('lockBtn').onclick=lock;
  if(activeTab==='loan')wireLoan();
  if(activeTab==='scenario')wireScenario();
  if(activeTab==='history')wireHistory();
  if(activeTab==='security')wireSecurity();
}
const num=id=>Number(document.getElementById(id).value||0),val=id=>document.getElementById(id).value;
function wireLoan(){
  document.getElementById('saveLoan').onclick=async()=>{
    Object.assign(data.profile,{product:val('product'),lender:val('lender'),balance:num('balance'),originalAmount:num('originalAmount'),
      interestRate:num('interestRate'),repaymentAmount:num('repaymentAmount'),offsetBalance:num('offsetBalance'),
      redrawAvailable:num('redrawAvailable'),startDate:val('startDate'),contractEndDate:val('contractEndDate'),
      nextRepaymentDate:val('nextRepaymentDate'),annualPackageFee:num('annualPackageFee'),
      packageFeeMonth:Math.min(12,Math.max(1,Math.round(num('packageFeeMonth')))),
      packageFeeDay:Math.min(31,Math.max(1,Math.round(num('packageFeeDay')))),amountSavedToDate:num('amountSavedToDate')});
    await saveData();activeTab='dashboard';render();
  };
  document.getElementById('starterImport').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    try{
      const obj=JSON.parse(await file.text());
      if(!obj.profile||typeof obj.profile!=='object')throw new Error();
      Object.assign(data.profile,obj.profile);
      if(Array.isArray(obj.interestHistory))data.interestHistory=obj.interestHistory;
      if(Array.isArray(obj.snapshots))data.snapshots=obj.snapshots;
      await saveData();alert('Private starter data imported and encrypted in this app.');activeTab='dashboard';render();
    }catch(_){alert('That is not a valid starter-data file.')}
  };
}
function wireScenario(){
  document.getElementById('saveScenario').onclick=async()=>{data.scenario={rate:num('scRate'),monthlyRepayment:num('scRepayment'),monthlyExtra:num('scExtra'),offsetBalance:num('scOffset')};await saveData();render()};
  document.getElementById('resetScenario').onclick=async()=>{data.scenario={rate:null,monthlyRepayment:null,monthlyExtra:0,offsetBalance:null};await saveData();render()};
}
function wireHistory(){
  document.getElementById('addSnapshot').onclick=async()=>{
    data.snapshots=data.snapshots||[];data.snapshots.push({date:val('snapDate'),balance:num('snapBalance'),offset:num('snapOffset'),rate:num('snapRate')});
    data.profile.balance=num('snapBalance');data.profile.offsetBalance=num('snapOffset');data.profile.interestRate=num('snapRate');
    await saveData();render();
  };
}
function wireSecurity(){
  document.getElementById('exportVault').onclick=()=>{
    const raw=localStorage.getItem(VAULT_KEY);if(!raw)return;
    const blob=new Blob([raw],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);
    a.download=`home-loan-encrypted-backup-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  document.getElementById('importVault').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    try{const vault=JSON.parse(await file.text());if(!vault.salt||!vault.iv||!vault.ciphertext)throw new Error();
      if(!confirm('Replace this device vault with the encrypted backup?'))return;localStorage.setItem(VAULT_KEY,JSON.stringify(vault));lock();
    }catch(_){alert('Invalid encrypted backup.')}
  };
  document.getElementById('deleteVault').onclick=()=>{if(confirm('Delete this device vault? You will need a backup to restore it.')){localStorage.removeItem(VAULT_KEY);lock()}};
}
login();
})();
