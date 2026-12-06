// Synthetic demo output: no installation, network request, or server is started.
const lines = [
  '\u001b[1;35m  ✦  MOTION LAB\u001b[0m  /  terminal preview',
  '',
  '  \u001b[36m→\u001b[0m Reading workspace configuration',
  '  \u001b[36m→\u001b[0m Preparing the preview',
  '  \u001b[32m✓\u001b[0m Theme tokens resolved',
  '  \u001b[32m✓\u001b[0m Components ready',
  '  \u001b[32m✓\u001b[0m Styles compiled',
  '',
  '  \u001b[35m✦\u001b[0m Preview ready',
  '  \u001b[2m  Demo output · no server or installation is running\u001b[0m',
];
for (const line of lines) {
  console.log(line);
  await new Promise(resolve => setTimeout(resolve, 250));
}
