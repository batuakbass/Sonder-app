const https = require('https');
const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
  console.error("No API key provided. Set GEMINI_API_KEY environment variable.");
  process.exit(1);
}

const data = JSON.stringify({
  contents: [{ parts: [{ text: "Hello" }] }],
});

const options = {
  hostname: 'generativelanguage.googleapis.com',
  path: `/v1beta/models/gemini-1.5-flash-latest:generateContent?key=${apiKey}`,
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': data.length
  }
};

const req = https.request(options, (res) => {
  let responseData = '';

  res.on('data', (chunk) => {
    responseData += chunk;
  });

  res.on('end', () => {
    console.log(`STATUS: ${res.statusCode}`);
    console.log(`BODY: ${responseData}`);
  });
});

req.on('error', (error) => {
  console.error(error);
});

req.write(data);
req.end();
