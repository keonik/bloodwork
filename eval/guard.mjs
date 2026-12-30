let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  const e = JSON.parse(input);
  const browser = ['look', 'goto', 'click', 'fill', 'select', 'press'];
  console.log(JSON.stringify(e.event === 'tool_call' && !browser.includes(e.tool) ? { block: true, reason: 'Only the browser tools may be used: ' + browser.join(', ') } : {}));
});
