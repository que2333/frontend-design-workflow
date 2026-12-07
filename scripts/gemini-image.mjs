import { readFile, writeFile } from 'node:fs/promises';

const imageExtensions = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };

async function main() {
  const [model, promptFile, outputStem, aspectRatio] = process.argv.slice(2);
  if (!/^gemini-[\w.-]+$/.test(model ?? '') || !promptFile || !outputStem) {
    throw new Error('Usage: node gemini-image.mjs <model-id> <prompt-file> <output-stem> [aspect-ratio]');
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  if (!apiKey) throw new Error('Set GEMINI_API_KEY or GOOGLE_API_KEY in the local environment.');

  const prompt = (await readFile(promptFile, 'utf8')).trim();
  if (!prompt) throw new Error('The prompt file is empty.');

  const generationConfig = { responseModalities: ['IMAGE'] };
  if (aspectRatio) generationConfig.imageConfig = { aspectRatio };

  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok) throw new Error(`Gemini API returned HTTP ${response.status}.`);

  const result = await response.json();
  const parts = result.candidates?.flatMap(candidate => candidate.content?.parts ?? []) ?? [];
  const image = parts.map(part => part.inlineData).find(data => data?.data && imageExtensions[data.mimeType]);
  if (!image) {
    const reason = result.promptFeedback?.blockReason ?? result.candidates?.[0]?.finishReason;
    throw new Error(`Gemini returned no supported image${reason ? ` (${reason})` : ''}.`);
  }

  const outputFile = outputStem + imageExtensions[image.mimeType];
  await writeFile(outputFile, Buffer.from(image.data, 'base64'), { flag: 'wx' });
  console.log(outputFile);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
