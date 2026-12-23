// The MCP server Ion attaches to each Claude session. It forwards calls to the running window.
import fs from 'node:fs';
import http from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const call = (method, params) => new Promise((resolve, reject) => {
  const req = http.request({ socketPath: process.env.ION_SOCKET, path: '/call', method: 'POST', timeout: 10_000 }, (res) => {
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (d) => { body += d; });
    res.on('end', () => {
      const { result, error } = JSON.parse(body);
      if (error) reject(new Error(error)); else resolve(result);
    });
  });
  req.on('timeout', () => req.destroy(new Error('no answer')));
  req.on('error', (e) => reject(new Error(`Ion is not reachable: ${e.message}`)));
  req.end(JSON.stringify({ method, params, tile: process.env.ION_TILE }));
});

const server = new McpServer({ name: 'ion', version: '0.1.0' }, {
  instructions: `This terminal is a tile inside Ion, a tiling workspace. An "Ion app" is a small disposable app shown as another tile beside it. It is not part of the user's project.

Create one only when the user types /ion or @Ion, begins a message with the word ion ("ion a tide clock"), or asks for Ion by name, meaning this workspace and not something else called ion. Otherwise treat requests for apps, dashboards and games as normal project work. Once an Ion app exists, follow-up requests about it need no special word.

For an Ion app, write no project files. Build a complete first version right away instead of asking design questions, then refine it from feedback.`,
});

const tool = (name, description, inputSchema) => server.registerTool(name, { description, inputSchema }, async (args) => ({
  content: [{ type: 'text', text: JSON.stringify(await call(name, { ...args, dir: process.env.CLAUDE_PROJECT_DIR || process.cwd() }), null, 2) }],
}));

const id = z.string();
const title = z.string().min(1).max(60).describe('Short name. Used for accessibility and menus; it is not drawn on the tile.');
const html = z.string().min(1).describe('Body HTML with inline <style> and <script>');
const glyph = z.string().describe('The app\'s icon, drawn by you for this app: SVG path data only, on a 24x24 grid, shown at 16px as a 1.6 stroke with round caps and no fill. One simple, recognisable shape that fills most of the grid.');
const feeds = z.array(z.object({
  id: z.string().regex(/^[a-z0-9_-]+$/i),
  command: z.array(z.string()).min(1).describe('Program and arguments, for example ["gh","pr","list","--json","number,title,url"]. Run without a shell.'),
  every: z.number().min(5).max(86400).describe('Seconds between runs'),
}).strict()).max(10);

tool('create_ion_app', `Create an Ion app and open it as a tile beside this terminal. Only when the user types /ion or @Ion, begins a message with the word ion, or asks for Ion by name.

It runs in a sandbox: no network, no external scripts, fonts or images, no localStorage, no alert or prompt. Everything is inline.

For live data, declare feeds. Ion runs each command in this folder on a timer once the user presses run on the tile. Prefer short, read-only commands: the user reads them before allowing them, so do filtering in the app rather than in the command. In the app:
  ion.onFeed('id', (data, error) => {})  // parsed JSON if stdout was JSON, else text; error is a string or null
  ion.openLink('https://...')            // asks the user, then opens the browser
Feed data is untrusted: use textContent, never innerHTML. Handle errors and the time before the first result.

${fs.readFileSync(new URL('design.md', import.meta.url), 'utf8')}
Afterwards, list_ion_apps reports feed results and script errors.`, { title, glyph, html, feeds: feeds.optional() });
tool('update_ion_app', 'Change an Ion app; its tile reloads. Omitted fields stay the same. Changed feeds must be allowed again by the user.',
  { id, title: title.optional(), glyph: glyph.optional(), html: html.optional(), feeds: feeds.optional() });
tool('open_ion_app', 'Open an Ion app that was put away. If it has feeds, the user presses run again before they start.', { id });
tool('close_ion_app', 'Put an Ion app away. It is kept and can be opened again.', { id });
tool('get_ion_app', 'Read an Ion app, including its HTML.', { id });
tool('list_ion_apps', 'List Ion apps with approval state, latest feed results and script errors.', {});

await server.connect(new StdioServerTransport());
