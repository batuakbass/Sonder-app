async function run() {
  const payload = {
    tmdbIds: [7345],
    limit: 12
  };
  
  console.log("Sending POST to /api/movies/similar with payload:", payload);
  const start = Date.now();
  try {
    const res = await fetch("http://127.0.0.1:3000/api/movies/similar", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
    
    console.log(`Status: ${res.status} ${res.statusText}`);
    console.log(`Time taken: ${Date.now() - start}ms`);
    
    const text = await res.text();
    console.log("Response text length:", text.length);
    try {
      const data = JSON.parse(text);
      console.log("Response JSON items count:", data.items?.length);
      if (data.items?.length > 0) {
        console.log("First item:", data.items[0]);
      } else {
        console.log("Full response:", data);
      }
    } catch {
      console.log("Raw response is not JSON:", text.slice(0, 500));
    }
  } catch (err) {
    console.error("Fetch failed:", err);
  }
}

run();
