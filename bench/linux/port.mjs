// The RealWorld e2e suite (realworld-apps/realworld, specs/e2e) ported to bwork, one test per
// Playwright test, with the same titles so results pair up.
// usage: node bench/linux/port.mjs OUT.bwork
//
// Ground rules:
// - Faking or altering traffic (page.route) has no bwork equivalent: those tests are not ported.
// - Only observing a request is done with an XHR/fetch hook from `eval` (marked "hook").
// - API setup through Playwright's `request` fixture becomes `fetch` from `eval` in the page.
// - A second browser context becomes clearing localStorage in the same one.
// - The suite's own afterEach and in-test sleeps are kept as `wait`.
// - Every run starts from the same seeded database, so fixed names replace Date.now().
import { writeFileSync } from 'node:fs';

const q = (s) => JSON.stringify(String(s));
const J = JSON.stringify;
const PASSWORD = 'password123';
const IMAGE = 'https://api.realworld.io/images/smiley-cyrus.jpeg';

// One-line steps.
const goto = (p) => `goto ${q(p)}`;
const click = (s) => `click ${q(s)}`;
const fill = (s, v) => `fill ${q(s)} ${q(v)}`;
const press = (k) => `press ${k}`;
const wait = (w) => `wait ${/^\d+$/.test(String(w)) ? w : q(w)}`;
const js = (e) => `expect js ${q(e)}`;
const run = (e) => `eval ${q(e)}`;
const visible = (s) => `expect visible ${q(s)}`;
const hidden = (s) => `expect hidden ${q(s)}`;
const text = (s, v) => `expect text ${q(s)} ${q(v)}`;
const value = (s, v) => `expect value ${q(s)} ${q(v)}`;
const count = (s, n) => `expect count ${q(s)} ${n}`;
const all = (s) => `[...document.querySelectorAll(${J(s)})]`;
const norm = (e) => `(${e}).textContent.replace(/\\s+/g,' ').trim()`;
// toHaveText with a string is the whole text; toHaveURL with a path is the whole URL.
const exact = (s, v) => js(`${all(s)}.length===1&&${norm(`document.querySelector(${J(s)})`)}===${J(v)}`);
const url = (p) => js(`location.pathname+location.search===${J(p)}`);
const urlHas = (re) => js(`${re}.test(location.href)`);
const attr = (s, name, v) => js(`document.querySelector(${J(s)})?.getAttribute(${J(name)})===${J(v)}`);
const attrHas = (s, name, v) => js(`document.querySelector(${J(s)})?.getAttribute(${J(name)})?.includes(${J(v)})`);
const active = (s) => js(`/active/.test(document.querySelector(${J(s)})?.className)`);
const activeTab = (t) => js(`${all('.nav-link')}.some(e=>e.textContent.includes(${J(t)})&&/active/.test(e.className))`);

// `:has-text()` is Playwright's own, so: filter by text in the page.
const matching = (css, t) => `${all(css)}.filter(e=>vis(e)&&e.textContent.toLowerCase().includes(${J(t.toLowerCase())}))`;
const has = (css, t) => js(`${matching(css, t)}.length>0`);
const lacks = (css, t) => js(`${matching(css, t)}.length===0`);
let tag = 0;
// Waits for the element, then tags it so that the click itself is a real one.
const clickIn = (find) => {
  const id = `bw${++tag}`;
  return [js(`!!(${find})`), run(`((${find}).id=${J(id)})`), click(`#${id}`)];
};
const clickHas = (css, t) => clickIn(`${all(css)}.find(e=>e.textContent.includes(${J(t)}))`);
const clickFirst = (css) => clickIn(`document.querySelector(${J(css)})`);

const reload = () => [run('(window.__old=1,location.reload(),1)'), js("!window.__old&&document.readyState==='complete'")];
const signOut = () => run('(localStorage.clear(),1)');
// Full load of a path only the page knows.
const assign = (expr) => [run(`(window.__old=1,location.assign(${expr}),1)`), js("!window.__old&&document.readyState==='complete'")];

const user = (n) => ({ username: `bw${n}`, email: `bw${n}@example.com`, password: PASSWORD });
const register = (u) => [goto('/register'), fill('input[name="username"]', u.username), fill('input[name="email"]', u.email), fill('input[name="password"]', u.password), click('button[type="submit"]'), url('/')];
const login = (u) => [goto('/login'), fill('input[name="email"]', u.email), fill('input[name="password"]', u.password), click('button[type="submit"]'), url('/')];
const logout = () => [click('a[href="/settings"]'), click('text=Or click here to logout.'), url('/')];

const article = (n, tags = ['test', 'playwright']) => ({ title: `Test Article ${n}`, description: `Description for test article ${n}`, body: `This is the body content for test article created at ${n}. It contains enough text to be meaningful.`, tags });
const onArticle = () => js('/^\\/article\\/.+/.test(location.pathname)');
const create = (a) => [goto('/editor'), fill('input[name="title"]', a.title), fill('input[name="description"]', a.description), fill('textarea[name="body"]', a.body),
  ...a.tags.flatMap((t) => [fill('input[placeholder="Enter tags"]', t), press('Enter')]), click('text=Publish Article'), onArticle()];

const comments = '.card:not(.comment-form) .card-block';
const addComment = (t) => [wait('textarea[placeholder="Write a comment..."]'), fill('textarea[placeholder="Write a comment..."]', t),
  run(`(window.__n=${all(comments)}.length)`), click('text=Post Comment'), js(`${all(comments)}.length>=window.__n+1`)];
const card = (t) => `${all('.card:not(.comment-form)')}.find(e=>e.querySelector('.card-text')?.textContent.trim()===${J(t)})`;

const follow = (name) => [goto(`/profile/${name}`), ...clickHas('button', 'Follow'), has('button', 'Unfollow')];
const unfollow = (name) => [goto(`/profile/${name}`), ...clickHas('button', 'Unfollow'), has('button', 'Follow')];

const api = `const api=async(method,path,body,token)=>{const r=await fetch('/api'+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Token '+token}:{})},body:body&&JSON.stringify(body)});if(!r.ok)throw new Error(method+' '+path+' '+r.status);return r.json()};`;
const viaApi = (body) => run(`(async()=>{${api}${body};return 1})()`);
const registerViaApi = (u) => `const t=(await api('POST','/users',{user:${J(u)}})).user.token;`;
const manyArticles = (n, t) => `for(let i=0;i<${n};i++){await api('POST','/articles',{article:{title:'Test Article ${t} Number '+i,description:'Description for test article '+i,body:'Body content for test article '+i,tagList:[${J(t)}]}},t);await new Promise(r=>setTimeout(r,100))}`;

// hook: what page.waitForResponse and postDataJSON see, without touching the traffic.
const hook = run(`(()=>{const o=XMLHttpRequest.prototype.open,s=XMLHttpRequest.prototype.send,f=window.fetch;window.__seen=[];XMLHttpRequest.prototype.open=function(m,u){this.__m=m;this.__u=u;return o.apply(this,arguments)};XMLHttpRequest.prototype.send=function(b){this.addEventListener('load',()=>window.__seen.push({m:this.__m,u:this.__u,sent:b&&JSON.parse(b),status:this.status,got:this.responseText&&JSON.parse(this.responseText)}));return s.apply(this,arguments)};window.fetch=async(u,i={})=>{const r=await f(u,i);const got=await r.clone().json().catch(()=>null);window.__seen.push({m:i.method||u.method||'GET',u:String(u.url||u),sent:i.body&&JSON.parse(i.body),status:r.status,got});return r};return 1})()`);
const put = "window.__seen.find(x=>x.m==='PUT'&&x.u.includes('/user'))";
const current = 'window.__conduit_debug__?.getCurrentUser()';

const tests = [];
const file = (t) => t.slice(6, t.indexOf(':'));
let n = 0;
// `body` gets this test's number, which names its users and articles.
const test = (file, title, body, afterMs = 0) => {
  n += 1;
  const steps = body(n * 10).flat(9);
  if (afterMs) steps.push(wait(afterMs));
  tests.push(`test ${q(`${file}: ${title}`)}\n${steps.map((s) => `  ${s}`).join('\n')}\n`);
};

// health.spec.ts
test('health', 'app should load successfully', () => [goto('/'), visible('a.navbar-brand'), visible('nav.navbar')]);
test('health', 'API should be accessible', () => [goto('/'), run("fetch('/api/tags').then(r=>{if(!r.ok)throw new Error(r.status);return 1})")]);
test('health', 'can navigate to login page', () => [goto('/login'), text('h1', 'Sign in'), visible('input[name="email"]')]);
test('health', 'can navigate to register page', () => [goto('/register'), text('h1', 'Sign up'), visible('input[name="username"]')]);

// auth.spec.ts
const profileLink = (u) => `a[href="/profile/${u.username}"]`;
test('auth', 'should register a new user', (i) => { const u = user(i); return [register(u), url('/'), visible(profileLink(u)), click('a[href="/editor"]'), url('/editor')]; });
test('auth', 'should not register with a malformed email', (i) => { const u = user(i); return [goto('/register'), fill('input[name="username"]', u.username), fill('input[name="email"]', `${u.username}-not-an-email`), fill('input[name="password"]', u.password), click('button[type="submit"]'), 'wait networkidle', url('/register'), hidden(profileLink(u)), visible('nav.navbar a[href="/login"]')]; });
test('auth', 'should login with existing user', (i) => { const u = user(i); return [register(u), logout(), visible('a[href="/login"]'), login(u), visible(profileLink(u))]; });
test('auth', 'should show error for invalid login', () => [goto('/login'), fill('input[name="email"]', 'nonexistent@example.com'), fill('input[name="password"]', 'wrongpassword'), click('button[type="submit"]'), visible('.error-messages')]);
test('auth', 'should fail login with wrong password', (i) => { const u = user(i); return [register(u), logout(), goto('/login'), fill('input[name="email"]', u.email), fill('input[name="password"]', 'wrongpassword123'), click('button[type="submit"]'), visible('.error-messages'), url('/login')]; });
test('auth', 'should logout successfully', (i) => { const u = user(i); return [register(u), visible(profileLink(u)), logout(), visible('a[href="/login"]'), hidden(profileLink(u))]; });
test('auth', 'should prevent accessing editor when not logged in', () => [goto('/editor'), js("location.pathname!=='/editor'")]);
test('auth', 'should maintain session after page reload', (i) => { const u = user(i); return [register(u), reload(), visible(profileLink(u))]; });
test('auth', 'should handle invalid token on page reload gracefully', () => [goto('/'), run("(localStorage.setItem('jwtToken','invalid-token-that-will-cause-401'),1)"), reload(),
  visible('a[href="/login"]'), visible('a[href="/register"]'), js('(window.__conduit_debug__.getToken()??null)===null'), js("window.__conduit_debug__.getAuthState()==='unauthenticated'")]);

// articles.spec.ts: beforeEach registers, afterEach sleeps 500 ms.
const art = (title, body) => test('articles', title, (i) => [register(user(i)), body(i)], 500);
const tagPills = (a) => a.tags.map((t) => has('.tag-list .tag-default', t));
art('should create a new article', (i) => { const a = article(i); return [create(a), onArticle(), visible('.article-page'), exact('.article-page h1', a.title), text('.article-content p', a.body), tagPills(a)]; });
const toEditor = () => [assign("'/editor/'+location.pathname.split('/article/')[1]"), js(`!!document.querySelector('input[name="title"]')?.value`)];
art('should edit an existing article', (i) => { const a = article(i); return [create(a), toEditor(), fill('input[name="title"]', ''), fill('input[name="title"]', `Updated ${a.title}`), fill('input[name="description"]', ''), fill('input[name="description"]', `Updated ${a.description}`), click('text=Publish Article'), onArticle(), visible('.article-page'), exact('.article-page h1', `Updated ${a.title}`)]; });
art('should delete an article', (i) => { const a = article(i); return [create(a), click('text=Delete Article'), url('/'), lacks('h1', a.title)]; });
art('should favorite an article', () => [goto('/'), clickFirst('.article-preview h1'), ...clickHas('button.btn-outline-primary', 'Favorite'), has('button.btn-primary', 'Unfavorite'), has('button', 'Unfavorite')]);
art('should unfavorite an article', (i) => [goto('/'), wait('.article-preview'),
  clickIn(`(()=>{const me=document.querySelector('nav a[href^="/profile/"]')?.textContent.trim();return ${all('.article-preview')}.find(p=>p.querySelector('.author')?.textContent.trim()!==me)?.querySelector('h1')})()`),
  onArticle(), has('button', 'Favorite'), clickHas('button.btn-outline-primary', 'Favorite'), has('button.btn-primary', 'Unfavorite'),
  clickHas('button.btn-primary', 'Unfavorite'), has('button.btn-outline-primary', 'Favorite'), has('button', 'Favorite')]);
art('should view article from home feed', (i) => { const a = article(i); return [create(a), goto('/'), wait('.article-preview'), has('h1', a.title), clickHas('h1', a.title), onArticle(), visible('.article-page'), exact('.article-page h1', a.title)]; });
art('should display article preview correctly', (i) => { const a = article(i); const first = "document.querySelector('.article-preview')"; return [create(a), goto('/'),
  js(`${first}?.querySelector('h1')&&${norm(`${first}.querySelector('h1')`)}===${J(a.title)}`), text('.article-preview p', a.description), visible('.article-preview .author'),
  a.tags.map((t) => js(`[...${first}.querySelectorAll('.tag-list .tag-default')].some(e=>vis(e)&&e.textContent.includes(${J(t)}))`))]; });
// hook: the original watches the PUT body through page.route and lets it through unchanged.
const pill = '.tag-list .tag-pill i, .tag-list .tag-default i';
art('should remove all tags when editing an article', (i) => { const a = article(i); return [create(a), tagPills(a), toEditor(),
  a.tags.map((_, k) => [clickFirst(pill), wait(100), count(pill, a.tags.length - k - 1)]), hook, click('text=Publish Article'), onArticle(),
  js("window.__seen.some(x=>x.m==='PUT'&&JSON.stringify(x.sent?.article?.tagList)==='[]')"), count('.tag-list .tag-default', 0)]; });
art('should only allow author to edit/delete article', (i) => { const a = article(i); return [create(a), run('(sessionStorage.article=location.pathname,1)'), signOut(), register(user(i + 1)), assign('sessionStorage.article'), visible('.article-page h1'), lacks('a', 'Edit Article'), lacks('button', 'Delete Article')]; });

// comments.spec.ts: beforeEach registers and writes an article.
const com = (title, body) => test('comments', title, (i) => [register(user(i)), create(article(i)), body(i)], 500);
com('should add a comment to an article', () => { const t = 'This is a test comment from Playwright!'; return [addComment(t), has(comments, t)]; });
com('should delete own comment', () => { const t = 'Comment to be deleted'; return [addComment(t), has(comments, t), clickIn(`${card(t)}?.querySelector('span.mod-options i.ion-trash-a')`), lacks(comments, t)]; });
com('should display multiple comments', () => { const ts = ['First comment', 'Second comment', 'Third comment']; return [ts.map(addComment), ts.map((t) => has(comments, t)), count(comments, 3)]; });
const box = 'textarea[placeholder="Write a comment..."]';
com('should require login to post comment', () => [run('(sessionStorage.article=location.pathname,1)'), signOut(), assign('sessionStorage.article'), wait(`${box}, a[href="/login"]`), visible('a[href="/login"]'), hidden(box)]);
com('should only allow comment author to delete', (i) => { const t = `Comment by logged in user ${i}`; return [goto('/'), visible('.article-preview h1'), clickFirst('.article-preview h1'), onArticle(),
  js("!document.querySelector('.card:not(.comment-form) span.mod-options i.ion-trash-a')||!vis(document.querySelector('.card:not(.comment-form) span.mod-options i.ion-trash-a'))"),
  addComment(t), js(`!!${card(t)}?.querySelector('span.mod-options i.ion-trash-a')&&vis(${card(t)}.querySelector('span.mod-options i.ion-trash-a'))`)]; });
com('should handle long comments', () => { const t = 'This is a very long comment. '.repeat(50); return [addComment(t), has('p', t.trim())]; });
com('should preserve comments after page reload', () => { const t = 'Persistent comment'; return [addComment(t), reload(), has(comments, t)]; });
com('should clear comment form after posting', () => [addComment('Test comment'), value(box, '')]);

// social.spec.ts
const social = (title, body) => test('social', title, body, 500);
social('should follow and unfollow a user', (i) => [register(user(i)), follow('johndoe'), has('button', 'Unfollow'), unfollow('johndoe'), has('button', 'Follow')]);
social('should view own profile', (i) => { const u = user(i); return [register(u), click(profileLink(u)), exact('h4', u.username), has('a[href="/settings"]', 'Edit Profile Settings'), lacks('button', 'Follow')]; });
social('should view other user profile', (i) => [register(user(i)), goto('/profile/johndoe'), wait('h4'), exact('h4', 'johndoe'), has('button', 'Follow'), lacks('.user-info a[href="/settings"]', 'Edit Profile Settings'), visible('.article-preview')]);
social('should display user articles on profile', (i) => { const u = user(i), a = article(i), b = article(i + 1); return [register(u), create(a), create(b), goto(`/profile/${u.username}`), has('h1', a.title), has('h1', b.title)]; });
social('should display favorited articles on profile', (i) => { const u = user(i); return [register(u), goto('/'), wait('.article-preview'), clickFirst('.article-preview h1:first-child'), onArticle(),
  js(`${matching('button', 'favorite')}.length>0`),
  clickHas('button.btn-outline-primary', 'Favorite'), has('button.btn-primary', 'Unfavorite'), goto(`/profile/${u.username}`), has('a', 'Favorited'), clickHas('a', 'Favorited'), url(`/profile/${u.username}/favorites`), visible('.article-preview')]; });
social('should display followed users articles in feed', (i) => [register(user(i)), follow('johndoe'), goto('/'), wait('.feed-toggle'), clickHas('a', 'Your Feed'), wait('.article-preview'), visible('.article-preview')]);

// settings.spec.ts. hook: the originals read the PUT response with page.waitForResponse.
const set = (title, body) => test('settings', title, (i) => { const u = user(i); return [register(u), body(u, i)]; }, 500);
const submit = () => [hook, click('button[type="submit"]'), js(`${put}?.status===200`)];
const onProfile = (u) => js(`location.href.includes('/profile/${u.username}')`);
const got = (field, v) => js(`${put}.got.user.${field}===${J(v)}`);
const kept = (field, v) => js(`${current}?.${field}===${J(v)}`);
const token = js('(window.__conduit_debug__.getToken()??null)!==null');
const settingsFor = (u) => [goto('/settings'), value('input[name="username"]', u.username)];
set('should update bio only', (u, i) => { const bio = `Bio updated at ${i}`; return [settingsFor(u), fill('textarea[name="bio"]', bio), submit(), got('bio', bio), got('username', u.username), got('email', u.email), onProfile(u), token, kept('username', u.username), kept('bio', bio)]; });
set('should update image only', (u) => [settingsFor(u), fill('input[name="image"]', IMAGE), submit(), got('image', IMAGE), got('username', u.username), onProfile(u), token, kept('image', IMAGE)]);
set('should update bio and image together', (u, i) => { const bio = `Multi-update bio ${i}`; return [goto('/settings'), fill('textarea[name="bio"]', bio), fill('input[name="image"]', IMAGE), submit(), got('bio', bio), got('image', IMAGE), got('username', u.username), got('email', u.email), onProfile(u), token, kept('bio', bio), kept('image', IMAGE)]; });
set('should display updated bio on profile page', (u, i) => { const bio = `Visible bio ${i}`; return [goto('/settings'), fill('textarea[name="bio"]', bio), submit(), onProfile(u), text('.user-info', bio)]; });
set('should display updated image on profile page', (u) => [goto('/settings'), fill('input[name="image"]', IMAGE), submit(), onProfile(u), visible(`.user-img[src="${IMAGE}"]`)]);
set('should preserve username in navbar after update', (u, i) => [visible(`nav ${profileLink(u)}`), goto('/settings'), fill('textarea[name="bio"]', `Navbar test ${i}`), submit(), visible(`nav ${profileLink(u)}`)]);
set('should allow navigation to settings again after update', (u, i) => { const a = `First update ${i}`, b = `Second update ${i}`; return [goto('/settings'), fill('textarea[name="bio"]', a), submit(), onProfile(u), settingsFor(u), value('textarea[name="bio"]', a), fill('textarea[name="bio"]', b), submit(), kept('bio', b)]; });

// navigation.spec.ts: afterEach sleeps 1000 ms.
const nav = (title, body) => test('navigation', title, body, 1000);
nav('should navigate through main pages when logged out', () => [goto('/'), visible('a.navbar-brand'), click('a[href="/login"]'), url('/login'), click('nav a[href="/register"]'), url('/register'), click('a.navbar-brand'), url('/')]);
nav('should navigate through main pages when logged in', (i) => { const u = user(i); return [register(u), visible('nav a[href="/"]'), visible('a[href="/editor"]'), visible('a[href="/settings"]'), visible(profileLink(u)), click('a[href="/editor"]'), url('/editor'), click('a[href="/settings"]'), url('/settings'), click(profileLink(u)), url(`/profile/${u.username}`)]; });
const sidebar = '.sidebar .tag-list .tag-pill';
nav('should filter articles by tag', (i) => { const a = article(i, ['playwright-test', 'automation']); return [register(user(i)), create(a), goto('/'), wait('.sidebar .tag-list'),
  // The original picks another tag when this one is not listed; with this seed it always is.
  clickHas(sidebar, 'playwright-test'), has('.nav-link', 'playwright-test'), has('h1', a.title)]; });
nav('should switch between Global Feed and Your Feed', (i) => { const a = article(i); return [register(user(i)), create(a), goto('/'), wait('.article-preview'), clickHas('a', 'Global Feed'), wait('.article-preview'), has('h1', a.title), visible('.article-preview'), clickHas('a', 'Your Feed')]; });
nav('should display popular tags', (i) => [register(user(i)), create(article(i, ['popular', 'trending'])), goto('/'), visible('.sidebar .tag-list'), has(sidebar, 'popular'), has(sidebar, 'trending')]);
nav('should paginate articles', (i) => { const u = user(i), t = `pag${i}`; return [goto('/'), viaApi(registerViaApi(u) + manyArticles(12, t)), login(u), goto(`/tag/${t}`), wait('.article-preview'), js(`(n=>n>0&&n<=10)(${all('.article-preview')}.length)`)]; });
nav('should navigate to article from author name', (i) => { const u = user(i); return [register(u), create(article(i)), goto('/'), clickHas('.article-preview .author', u.username), url(`/profile/${u.username}`)]; });
nav('should show article count on profile tabs', (i) => { const u = user(i), a = article(i), b = article(i + 1); return [register(u), create(a), create(b), goto('/'),
  clickIn(`${all('.article-preview')}.find(p=>p.textContent.includes(${J(a.title)}))?.querySelector('button.btn-outline-primary')`),
  goto(`/profile/${u.username}`), count('.article-preview', 2), clickHas('a', 'Favorited'), count('.article-preview', 1)]; });
nav('should handle empty states gracefully', (i) => { const u = user(i); return [register(u), goto(`/profile/${u.username}`), wait('.user-info, h4'), clickHas('a', 'Favorited')]; });

// null-fields.spec.ts: afterEach sleeps 100 ms.
const nul = (title, body) => test('null-fields', title, body, 100);
const avatar = 'default-avatar.svg';
nul('newly registered user should show default avatar on profile page', (i) => { const u = user(i); return [register(u), goto(`/profile/${u.username}`), visible('.user-img'), attrHas('.user-img', 'src', avatar)]; });
nul('newly registered user should show default avatar in navbar', (i) => [register(user(i)), visible('nav .user-pic'), attrHas('nav .user-pic', 'src', avatar)]);
nul('newly registered user should show default avatar on article meta', (i) => [register(user(i)), create(article(i)), visible('.article-meta img'), attrHas('.article-meta img', 'src', avatar)]);
nul('newly registered user should show default avatar in comment section', (i) => [register(user(i)), create(article(i)), addComment('Test comment for avatar check'),
  visible('.comment-form .comment-author-img'), attrHas('.comment-form .comment-author-img', 'src', avatar), visible('.card:not(.comment-form) .comment-author-img'), attrHas('.card:not(.comment-form) .comment-author-img', 'src', avatar)]);
const apiUser = (u, ...updates) => viaApi(registerViaApi(u) + updates.map((x) => `await api('PUT','/user',{user:${J(x)}},t);`).join(''));
nul('setting image should display custom avatar on profile page', (i) => { const u = user(i); return [goto('/'), apiUser(u, { image: IMAGE }), login(u), goto(`/profile/${u.username}`), wait('.user-img'), attr('.user-img', 'src', IMAGE)]; });
nul('clearing image to empty string should restore default avatar', (i) => { const u = user(i); return [goto('/'), apiUser(u, { image: IMAGE }, { image: '' }), login(u), goto(`/profile/${u.username}`), wait('.user-img'), attrHas('.user-img', 'src', avatar)]; });
const bio = (v) => js(`document.querySelector('.user-info p')?.textContent.trim()===${J(v)}`);
nul('null bio should not render as literal "null" on profile page', (i) => { const u = user(i); return [register(u), goto(`/profile/${u.username}`), wait('.user-info'), bio('')]; });
nul('setting then clearing bio should not show stale data', (i) => { const u = user(i); return [wait(1000), goto('/'), apiUser(u, { bio: 'This is a test bio' }, { bio: '' }), login(u), goto(`/profile/${u.username}`), wait('.user-info'), bio('')]; });
nul('settings form should show empty string for null image', (i) => [register(user(i)), goto('/settings'), value('input[name="image"]', '')]);
nul('settings form should show empty string for null bio', (i) => [register(user(i)), goto('/settings'), value('textarea[name="bio"]', '')]);
nul('author avatars should render on other user articles in feed', () => [wait(1000), goto('/'), clickHas('a.nav-link', 'Global Feed'), js(`${all('.article-preview')}.length>=2`),
  js(`(p=>p.every(a=>{const i=a.querySelector('.article-meta img');return i&&vis(i)&&/\\.(svg|jpe?g|png|webp)(\\?.*)?$/i.test(i.getAttribute('src'))&&i.complete&&i.naturalWidth>0})&&new Set(p.map(a=>a.querySelector('.author')?.textContent.trim())).size>=2)(${all('.article-preview')})`)]);

// url-navigation.spec.ts: afterEach sleeps 1000 ms.
const nv = (title, body) => test('url-navigation', title, body, 1000);
nv('/ should show Global Feed for everyone', () => [goto('/'), activeTab('Global Feed'), visible('.article-preview'), url('/')]);
nv('/?feed=following should show Your Feed (authenticated)', (i) => [register(user(i)), goto('/?feed=following'), activeTab('Your Feed'), url('/?feed=following')]);
nv('/?feed=following should redirect to /login when not authenticated', () => [goto('/?feed=following'), url('/login')]);
nv('/tag/:tag should filter by tag', () => [goto('/'), wait('.sidebar .tag-list'), js(`!!document.querySelector('${sidebar}')?.textContent.trim()`),
  assign(`'/tag/'+document.querySelector('${sidebar}').textContent.trim()`), js(`${all('.nav-link')}.some(e=>vis(e)&&e.textContent.includes(decodeURIComponent(location.pathname.slice(5)))&&/active/.test(e.className))`)]);
const tabHref = (t, href) => js(`${all('.nav-link')}.find(e=>e.textContent.includes(${J(t)}))?.getAttribute('href')===${J(href)}`);
nv('tabs should have correct href attributes', (i) => [register(user(i)), goto('/'), wait('.feed-toggle'), tabHref('Your Feed', '/?feed=following'), tabHref('Global Feed', '/')]);
nv('clicking Your Feed should navigate to /?feed=following', (i) => [register(user(i)), url('/'), clickHas('.nav-link', 'Your Feed'), url('/?feed=following'), activeTab('Your Feed')]);
nv('clicking Global Feed should navigate to /', (i) => [register(user(i)), goto('/?feed=following'), activeTab('Your Feed'), clickHas('.nav-link', 'Global Feed'), url('/'), activeTab('Global Feed')]);
nv('empty Your Feed shows helpful message with link to Global Feed', (i) => [register(user(i)), goto('/?feed=following'), wait('.empty-feed-message'), text('.empty-feed-message', 'Your feed is empty'), visible('.empty-feed-message a[href="/"]')]);

const page2 = '.pagination .page-link';
const active2 = js(`${all('.pagination .page-item')}.some(e=>/active/.test(e.className)&&e.querySelector('.page-link')?.textContent.includes('2'))`);
const paged = (title, body) => nv(title, (i) => { const u = user(i), t = `pag${i}`; return [goto('/'), viaApi(registerViaApi(u) + manyArticles(15, t)), login(u), body(t)]; });
const tagPage = (t) => [goto(`/tag/${t}`), wait('.article-preview'), has(page2, '2')];
const onPage2 = (t) => urlHas(`/\\/tag\\/${t}\\?page=2/`);
paged('pagination should update URL with ?page=N', (t) => [tagPage(t), clickHas(page2, '2'), onPage2(t), active2]);
paged('should load correct page when navigating directly to ?page=N', (t) => [goto(`/tag/${t}?page=2`), wait('.article-preview'), active2, js("new URL(location.href).searchParams.get('page')==='2'")]);
nv('pagination URL preserves feed=following parameter', (i) => [register(user(i)), goto('/?feed=following'), wait('.article-preview, .empty-feed-message'), url('/?feed=following')]);
paged('pagination should work with /tag/:tag', (t) => [tagPage(t), clickHas(page2, '2'), url(`/tag/${t}?page=2`)]);
paged('page should reset when switching feeds', (t) => [tagPage(t), clickHas(page2, '2'), onPage2(t), clickHas('.nav-link', 'Global Feed'), url('/'), wait('.article-preview')]);
paged('tag pagination shows correct articles per page', (t) => [tagPage(t), count('.article-preview', 10), clickHas(page2, '2'), active2, wait('.article-preview'), onPage2(t), wait(500), count('.article-preview', 5)]);

// Playwright runs the files by name, and the tests share one database: same order here.
tests.sort((a, b) => file(a).localeCompare(file(b)));
writeFileSync(process.argv[2], tests.join(''));
console.log(`${tests.length} tests`);
