// The demo data the suite expects: johndoe and a second author, with tagged articles and comments.
// usage: node seed.mjs http://127.0.0.1:PORT/api
const base = process.argv[2];
const call = async (path, body, token) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Token ${token}` } : {}) }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
};
const tokens = [];
for (const name of ['johndoe', 'janedoe']) tokens.push((await call('/users', { user: { username: name, email: `${name}@example.com`, password: 'password123' } })).user.token);
for (let i = 0; i < 6; i++) {
  const { article } = await call('/articles', { article: { title: `Seed article ${i}`, description: `About seed ${i}`, body: `Seed body ${i}.`, tagList: ['welcome', `seed${i % 3}`] } }, tokens[i % 2]);
  await call(`/articles/${article.slug}/comments`, { comment: { body: `Seed comment ${i}` } }, tokens[(i + 1) % 2]);
}
