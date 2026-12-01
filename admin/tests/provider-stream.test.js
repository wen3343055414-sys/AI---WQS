import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { enableProviderStream, readProviderStream } from '../src/provider-stream.js';
import { parseReply } from '../src/model-protocols.js';

test('provider streaming emits real text fragments and keeps final usage for each protocol', async () => {
  const cases = [
    ['openai',
      [{ choices: [{ delta: { content: '实际' } }] }, { choices: [{ delta: { content: '回复' }, finish_reason: 'stop' }] },
        { usage: { prompt_tokens: 7, completion_tokens: 4, total_tokens: 11 } }]],
    ['anthropic',
      [{ type: 'message_start', message: { usage: { input_tokens: 7, output_tokens: 0 } } },
        { type: 'content_block_delta', delta: { type: 'text_delta', text: '实际' } },
        { type: 'content_block_delta', delta: { type: 'text_delta', text: '回复' } },
        { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 4 } }]],
    ['gemini',
      [{ candidates: [{ content: { parts: [{ text: '实际' }, { thought: true, text: '不公开' }] } }] },
        { candidates: [{ content: { parts: [{ text: '回复' }] }, finishReason: 'STOP' }],
          usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 4, totalTokenCount: 11 } }]],
  ];
  for (const [protocol, events] of cases) {
    const url = new URL('https://example.test/model:generateContent'), body = {};
    enableProviderStream({ protocol }, url, body);
    if (protocol === 'gemini') assert.equal(url.searchParams.get('alt'), 'sse');
    else assert.equal(body.stream, true);
    const payload = Buffer.from(events.map(event => 'data: ' + JSON.stringify(event) + '\r\n\r\n').join(''));
    const chunks = [...Array(Math.ceil(payload.length / 5))].map((_, i) => payload.subarray(i * 5, i * 5 + 5));
    const deltas = [];
    const raw = await readProviderStream(protocol, Readable.from(chunks), text => deltas.push(text));
    const answer = parseReply({ protocol }, raw);
    assert.deepEqual(deltas, ['实际', '回复']);
    assert.equal(answer.content, '实际回复');
    assert.equal(answer.finishReason, 'stop');
    assert.equal(answer.usage.totalTokens, 11);
  }
});
