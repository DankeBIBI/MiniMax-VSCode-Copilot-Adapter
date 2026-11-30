// Upstream sender: keeps the HTTP request in a child process so cancellation
// and timeouts are enforced by killing the process, matching the reference adapter.
import fs from 'node:fs';

async function main() {
  const { url, headers, body } = JSON.parse(fs.readFileSync(0, 'utf8'));
  const response = await fetch(url, { method: 'POST', headers, body });
  if (!response.ok) {
    const detail = await response.text();
    process.stderr.write(`STATUS:${response.status}\n${detail}\n`);
    process.exitCode = 1;
    return;
  }
  if (!response.body) {
    process.stderr.write('EMPTY_BODY\n');
    process.exitCode = 1;
    return;
  }
  for await (const chunk of response.body) {
    if (!process.stdout.write(Buffer.from(chunk))) {
      await new Promise((resolve) => process.stdout.once('drain', resolve));
    }
  }
}

main().catch((error) => {
  process.stderr.write(`CLIENT_ERR:${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
