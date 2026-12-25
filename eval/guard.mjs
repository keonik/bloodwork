// A Blood Lite hook for the eval: the model gets the browser and nothing else. Without it a model
// could read the site's source or state from the shell instead of using the pages.
let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  const e = JSON.parse(input);
  const browser = ['look', 'goto', 'click', 'fill', 'select', 'press'];
  console.log(JSON.stringify(e.event === 'tool_call' && !browser.includes(e.tool) ? { block: true, reason: 'Only the browser tools may be used: ' + browser.join(', ') } : {}));
});
