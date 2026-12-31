const asks = new Map();
const uploading = new Set();
const choosers = new Map();
let asked = 0;

function askHost(file, more = {}, ms = 10000) {
  const to = port;
  if (!to) return Promise.reject(new Error('bwork is not connected'));
  const n = ++asked;
  return new Promise((ok, no) => {
    const timer = setTimeout(() => answered({ n, file: 'refused', error: 'bwork did not answer' }), ms);
    asks.set(n, { ok, no, timer });
    to.postMessage({ file, n, ...more });
  });
}

function answered(m) {
  const waiting = asks.get(m.n);
  if (!waiting) return;
  asks.delete(m.n);
  clearTimeout(waiting.timer);
  if (m.file === 'refused') waiting.no(new Error(m.error));
  else waiting.ok(m);
}

function lost() {
  for (const n of [...asks.keys()]) answered({ n, file: 'refused', error: 'the browser lost bwork during the call' });
}

const TYPES = { txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', html: 'text/html', json: 'application/json', xml: 'application/xml', pdf: 'application/pdf', zip: 'application/zip', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', mp4: 'video/mp4', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
const typeOf = (name) => TYPES[name.split('.').pop().toLowerCase()] ?? '';

const accepts = (list, name, type) => {
  const wanted = list.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return !wanted.length || wanted.some((w) => (w.startsWith('.') ? name.toLowerCase().endsWith(w) : w.endsWith('/*') ? type.startsWith(w.slice(0, -1)) : type === w));
};

async function fileInput(tabId, s, sel) {
  if (!sel.startsWith('ref=') && !sel.startsWith('text=')) {
    const doc = await approved(tabId, s);
    const { result } = await script(tabId, s, doc, `let e=null;try{e=document.querySelector(${JSON.stringify(sel)})}catch{}return e&&e.matches('input[type=file]')?e:null`, false);
    if (result.objectId) return { objectId: result.objectId, doc };
  }
  const found = await element(tabId, s, sel);
  if (await on(tabId, found.objectId, "function(){return this.nodeName==='INPUT'&&this.type==='file'}")) return found;
  const aim = await actionable(tabId, s, sel);
  const { doc } = aim;
  const opened = new Promise((ok) => choosers.set(tabId, ok));
  try {
    await cdp(tabId, 'Page.setInterceptFileChooserDialog', { enabled: true });
    await press(tabId, s, aim);
    const chooser = await Promise.race([opened, sleep(3000).then(() => null)]);
    if (!chooser) throw new Error(`that page does not take a file there: clicking ${line(sel).slice(0, 60)} opened no file chooser`);
    if (chooser.frameId !== doc.id) throw inFrame();
    await same(tabId, s, doc);
    const { object } = await cdp(tabId, 'DOM.resolveNode', { backendNodeId: chooser.backendNodeId, executionContextId: await world(tabId, doc) });
    return { objectId: object.objectId, doc };
  } finally {
    choosers.delete(tabId);
    await chrome.debugger.sendCommand({ tabId }, 'Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => {});
  }
}

const stateOfInput = (sites) => `if(!(${allowed})(location.href,${JSON.stringify(sites)}))return 'the page changed during the call (its address changed); look again';
if((!this.isConnected&&!this.__loose)||this.nodeName!=='INPUT'||this.type!=='file')return 'that page does not take a file there: it is not a file input any more';
if(this.matches(':disabled'))return 'that page does not take a file there: the file input is disabled';`;

let writing = Promise.resolve();
function sentList(change) {
  const next = writing.catch(() => {}).then(async () => {
    const { sent = [] } = await chrome.storage.local.get('sent');
    await chrome.storage.local.set({ sent: change(sent).slice(0, 5) });
  });
  writing = next;
  return next;
}

async function record(name, url) {
  const entry = { id: crypto.randomUUID(), name: line(name), site: new URL(url).host, at: Date.now(), unsure: true };
  await sentList((sent) => [entry, ...sent]).catch((e) => { throw new Error(`nothing was given: the file could not be noted as sent first (${e.message})`); });
  return {
    given: () => sentList((sent) => sent.map((x) => (x.id === entry.id ? { ...x, unsure: false } : x))).catch(() => {}),
    refused: () => sentList((sent) => sent.filter((x) => x.id !== entry.id)).catch(() => {}),
  };
}

async function give(tabId, s, doc, objectId, body, ...values) {
  await live(s, tabId);
  if (!(await agent()).tabs.includes(tabId)) throw new Error('only the agent\'s own tabs can be given a file');
  await same(tabId, s, doc);
  const wrong = await on(tabId, objectId, `function(${values.map((_, i) => `v${i}`)}){${stateOfInput((await settings()).sites)}${body};return ''}`, ...values).catch(async (e) => {
    await same(tabId, s, doc);
    throw e;
  });
  if (wrong) throw Object.assign(new Error(wrong), { refused: true });
}

async function giveFile(tabId, s, args) {
  const { upload } = await chrome.storage.local.get('upload');
  if (!upload) throw new Error('uploading is off: the person at this browser can choose a folder in the Bloodwork popup');
  const wanted = String(args.file ?? '');
  if (!wanted) throw new Error('missing file');
  if (!args.target) throw new Error('missing target');
  const name = wanted.split('/').pop();
  const type = typeOf(name);
  const { objectId, doc } = await fileInput(tabId, s, String(args.target));
  const list = await on(tabId, objectId, 'function(){return this.accept}');
  if (!accepts(list, name, type)) throw new Error(`that page does not take that file there: it accepts only ${quoted(list)}`);
  await on(tabId, objectId, 'function(){this.__loose=!this.isConnected}');
  await give(tabId, s, doc, objectId, 'this.__bwork=[]');
  const stillChosen = async () => {
    const now = (await chrome.storage.local.get('upload')).upload;
    if (now?.path !== upload.path || now?.inode !== upload.inode) throw new Error('the upload folder was changed during the call');
  };
  let opened = false;
  try {
    const { size } = await askHost('open', { folder: upload.path, dev: upload.dev, inode: upload.inode, name: wanted });
    opened = true;
    for (let at = 0; at < size;) {
      await stillChosen();
      const { data } = await askHost('chunk');
      await give(tabId, s, doc, objectId, 'this.__bwork.push(Uint8Array.from(atob(v0),c=>c.charCodeAt(0)))', data);
      at += (data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
    }
    await stillChosen();
    const noted = await record(name, doc.url);
    try {
      await live(s, tabId);
    } catch (e) {
      await noted.refused();
      throw e;
    }
    s.note = 'the file may have been given to the page: ';
    const set = `const f=new File(this.__bwork,v0,{type:v1});if(f.size!==v2)return 'the file did not arrive whole';const d=new DataTransfer();d.items.add(f);this.files=d.files;
if(this.files[0]?.size!==v2)return 'that page does not take a file there';this.dispatchEvent(new Event('input',{bubbles:true,composed:true}));this.dispatchEvent(new Event('change',{bubbles:true}))`;
    await give(tabId, s, doc, objectId, set, name, type, size).catch(async (e) => {
      if (e.refused) {
        s.note = '';
        await noted.refused();
      }
      throw e;
    });
    s.note = 'the file was given to the page, then: ';
    await noted.given();
    return `gave the file input ${quoted(name)}, ${size} bytes`;
  } finally {
    if (opened) port?.postMessage({ file: 'close' });
    await on(tabId, objectId, 'function(){delete this.__bwork}').catch(() => {});
  }
}
