// Opens the last argument as a tab in the running browser whose profile is the first argument.
import { readFileSync } from 'node:fs';

const [profile, ...rest] = process.argv.slice(2);
const url = rest.at(-1);
const [port, ws] = readFileSync(`${profile}/DevToolsActivePort`, 'utf8').split('\n');
const socket = new WebSocket(`ws://127.0.0.1:${port}${ws}`);
socket.addEventListener('open', () => socket.send(JSON.stringify({ id: 1, method: 'Target.createTarget', params: { url } })));
socket.addEventListener('message', () => process.exit(0));
