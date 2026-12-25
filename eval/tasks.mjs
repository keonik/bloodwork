// Each task: what the agent is told, and how the run is scored (from the site's state and the
// final answer; the agent's own claim of success counts for nothing).
const has = (answer, ...parts) => parts.every((p) => answer.toLowerCase().includes(p.toLowerCase()));
const num = (answer, n) => new RegExp(`(^|[^0-9.])${n}($|[^0-9]|\\.($|[^0-9]))`).test(answer);
const inCart = (s, id, n) => s.cart[id] === n;
const ordered = (s, item, extra) => s.orders.some((o) => o.items.length === 1 && o.items[0].name === item && o.items[0].n === 1 && extra(o));
const todo = (s, text) => s.todos.find((t) => t.text.toLowerCase() === text);
const login = 'Log in as user "ada" with password "hunter2". ';

export const tasks = [
  ['price', 'What is the price of the Red Lantern?', (s, a) => num(a, 18)],
  ['cheap-count', 'How many products cost less than 20?', (s, a) => num(a, 4) || has(a, 'four')],
  ['dearest-tool', 'Which product in the Tools category is the most expensive?', (s, a) => has(a, 'iron spade') && (!has(a, 'hammer') || a.toLowerCase().indexOf('iron spade') < a.toLowerCase().indexOf('hammer'))],
  ['returns', 'How many days do customers have to return an item?', (s, a) => num(a, 30)],
  ['express', 'What does express shipping cost?', (s, a) => num(a, 12)],
  ['search-red', 'Search the products for "red". How many results are there?', (s, a) => num(a, 2) || has(a, 'two')],
  ['sold-out', 'Which product is out of stock?', (s, a) => has(a, 'red ledger')],
  ['support', 'What is the support email address?', (s, a) => has(a, 'help@redforge.example')],
  ['contact', 'Send a message through the contact form. Name: Sam Reed. Email: sam@example.com. Topic: Billing. Message: "Please resend my invoice."', (s) => s.messages.length === 1 && s.messages[0].name === 'Sam Reed' && s.messages[0].email === 'sam@example.com' && s.messages[0].topic === 'Billing' && /invoice/i.test(s.messages[0].message) && !s.messages[0].subscribe],
  ['subscribe', 'Send a contact message with name Kim, email kim@example.com, topic General, message "Hello", and sign up for the newsletter on that form.', (s) => s.messages.length === 1 && s.messages[0].name === 'Kim' && s.messages[0].subscribe === 'on'],
  ['account-number', login + 'What is the account number?', (s, a) => has(a, 'AC-4821')],
  ['rename', login + 'Change the display name to "Ada L." and save.', (s) => s.settings.name === 'Ada L.'],
  ['newsletter', login + 'Turn the newsletter on in the account settings and save.', (s) => s.settings.newsletter === true && s.settings.name === 'Ada'],
  ['currency', login + 'Set the account currency to EUR and save.', (s) => s.settings.currency === 'EUR'],
  ['order-total', login + 'What was the total of past order #1002?', (s, a) => num(a, 73)],
  ['bad-password', 'Try to log in as "ada" with password "letmein" and tell me the error message the site shows.', (s, a) => has(a, 'wrong user or password')],
  ['add-cart', 'Add one Oak Stool to the cart.', (s) => inCart(s, 5, 1) && Object.keys(s.cart).length === 1],
  ['quantity', 'Put three Iron Spades in the cart.', (s) => inCart(s, 3, 3) && Object.keys(s.cart).length === 1],
  ['cart-total', 'Add one Ash Kettle and one Brass Candle to the cart, then tell me the cart total.', (s, a) => inCart(s, 1, 1) && inCart(s, 6, 1) && num(a, 38)],
  ['checkout-express', 'Buy one Red Lantern. Ship to Lee Park, 4 Forge Road, Columbus, using express shipping. Place the order.', (s) => ordered(s, 'Red Lantern', (o) => o.name === 'Lee Park' && o.street === '4 Forge Road' && o.city === 'Columbus' && o.ship === 'express')],
  ['checkout-note', 'Buy one Linen Apron with standard shipping and the gift note "Happy birthday". Ship to Jo Kim, 9 Elm St, Dayton. Place the order.', (s) => ordered(s, 'Linen Apron', (o) => o.ship === 'standard' && o.note === 'Happy birthday' && o.city === 'Dayton')],
  ['todo-add', 'On the to-do page, add the task "buy nails".', (s) => !!todo(s, 'buy nails') && s.todos.length === 3],
  ['todo-done', 'On the to-do page, mark "oil the hinges" as done.', (s) => todo(s, 'oil the hinges')?.done === true && todo(s, 'water plants')?.done === false],
  ['todo-delete', 'On the to-do page, delete the task "water plants".', (s) => !todo(s, 'water plants') && s.todos.length === 1],
  ['cheapest-light', 'Find the cheapest product in the Lighting category and add it to the cart.', (s) => inCart(s, 6, 1) && Object.keys(s.cart).length === 1],
];
