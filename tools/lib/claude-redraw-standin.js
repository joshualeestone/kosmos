'use strict';

/* kosmos#10779: a small stand-in for the model, on this computer only. The real Claude Code is pointed at it, a typed
   line "SCREEN <name>" names one of our screens, and the answer is the tool call that makes Claude Code draw it. No
   account, no tokens, the same call every time. It keeps what came back, so a key press can be checked by its effect. */
const http = require('node:http');

const USAGE = { input_tokens: 100, output_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

// The last thing the person's side said. Claude Code adds system notes after it, and after a declined call the next
// typed line rides in the same message as that call's result (both measured on 2.1.345).
function lastSaid(body) {
  const said = (body.messages || []).filter((m) => m && m.role === 'user').slice(-1)[0] || {};
  const parts = Array.isArray(said.content) ? said.content : [{ type: 'text', text: String(said.content || '') }];
  return {
    text: parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n'),
    results: parts.filter((p) => p.type === 'tool_result'),
  };
}

const flat = (c) => (Array.isArray(c) ? c.map((x) => x.text || '').join('\n') : String(c || ''));

/** start(calls) -> { port, asked: [{ name, tool, offered }], results: Map(name -> { text, error }), stop }.
 *  calls: { name: [tool, input] }. `offered` is false when this Claude Code did not offer that tool at all. */
async function start(calls) {
  const asked = [];
  const results = new Map();
  const ids = new Map();
  let n = 0;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (/count_tokens/.test(req.url)) return json(200, { input_tokens: 100 });
      if (!/^\/v1\/messages(\?|$)/.test(req.url)) return json(404, {});
      let body;
      try { body = JSON.parse(raw); } catch { return json(400, {}); }
      const { text, results: came } = lastSaid(body);
      for (const r of came) if (ids.has(r.tool_use_id)) results.set(ids.get(r.tool_use_id), { text: flat(r.content), error: r.is_error === true });
      const tools = (body.tools || []).map((t) => t.name);
      const m = /SCREEN (\w+)/.exec(text);
      const call = m && tools.length > 0 ? calls[m[1]] : null;   // a request with no tools is a side job, such as a title
      const offered = Boolean(call) && tools.includes(call[0]);
      if (call) asked.push({ name: m[1], tool: call[0], offered });
      let block = { type: 'text', text: '' };
      if (offered) {
        n += 1;
        block = { type: 'tool_use', id: 'toolu_standin' + n, name: call[0], input: {} };
        ids.set(block.id, m[1]);
      }
      const why = offered ? 'tool_use' : 'end_turn';
      const msg = { id: 'msg_standin' + Date.now(), type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: USAGE };
      if (!body.stream) return json(200, { ...msg, stop_reason: why, content: [offered ? { ...block, input: call[1] } : { type: 'text', text: 'Done.' }] });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const ev = (type, d) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
      ev('message_start', { message: msg });
      ev('content_block_start', { index: 0, content_block: block });
      ev('content_block_delta', { index: 0, delta: offered ? { type: 'input_json_delta', partial_json: JSON.stringify(call[1]) } : { type: 'text_delta', text: 'Done.' } });
      ev('content_block_stop', { index: 0 });
      ev('message_delta', { delta: { stop_reason: why, stop_sequence: null }, usage: { output_tokens: 10 } });
      ev('message_stop', {});
      return res.end();
    });
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
  return { port: server.address().port, asked, results, stop: () => new Promise((ok) => { server.closeAllConnections(); server.close(ok); }) };
}

module.exports = { start, lastSaid };
