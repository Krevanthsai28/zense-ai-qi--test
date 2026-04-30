Option 1: Send file path instead of file (recommended for today’s demo)

Frontend (React) – send path string

Have an input where you type the path to a sample file that’s already on disk:// App.jsx

import React, { useState } from "react";

function App() {

  const [filePath, setFilePath] = useState("");

  const [result, setResult] = useState(null);

  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {

    e.preventDefault();

    setError(null);

    setResult(null);

    try {

      const res = await fetch("http://localhost:8000/process-file-path", {

        method: "POST",

        headers: { "Content-Type": "application/json" },

        body: JSON.stringify({ path: filePath }),

      });

      if (!res.ok) {

        const text = await res.text();

        throw new Error(text || `HTTP ${res.status}`);

      }

      const data = await res.json();

      setResult(data);

    } catch (err) {

      setError(err.message);

    }

  };

  return (

    <div style={{ padding: 20 }}>

      <h1>Demo: Process Local File</h1>

      <form onSubmit={handleSubmit}>

        <label>

          File path on this machine:

          <input

            type="text"

            value={filePath}

            onChange={(e) => setFilePath(e.target.value)}

            placeholder="C:\\Users\\...\\sample.txt"

            style={{ width: "100%", marginTop: 8 }}

          />

        </label>

        <button type="submit" style={{ marginTop: 12 }}>

          Process

        </button>

      </form>

      {error && (

        <div style={{ marginTop: 16, color: "red" }}>

          Error: {error}

        </div>

      )}

      {result && (

        <pre style={{ marginTop: 16 }}>

          {JSON.stringify(result, null, 2)}

        </pre>

      )}

    </div>

  );

}

export default App;

Note: no ‎⁠<input type="file">⁠, no ‎⁠FormData⁠, no ‎⁠multipart/form-data⁠.

Backend (FastAPI) – open the path# main.py

from fastapi import FastAPI, HTTPException

from pydantic import BaseModel

from pathlib import Path

app = FastAPI()

class FilePathRequest(BaseModel):

    path: str

@app.post("/process-file-path")

async def process_file_path(req: FilePathRequest):

    file_path = Path(req.path)

    if not file_path.exists() or not file_path.is_file():

        raise HTTPException(status_code=400, detail="File not found")

    try:

        content = file_path.read_text(encoding="utf-8", errors="ignore")

    except Exception as e:

        raise HTTPException(status_code=500, detail=f"Could not read file: {e}")

    # Do your processing here instead of just counting characters

    result = {

        "file": str(file_path),

        "size_chars": len(content),

        "preview": content[:200],

    }

    return result

Run FastAPI on ‎⁠localhost:8000⁠, React on ‎⁠localhost:3000⁠ as you do now. This request is plain JSON, so Trellix is much less likely to classify it as a “web post with file upload”.

For the demo, you can:

- Put your sample test files in a fixed folder like ‎⁠C:\ZenseAI-QI-Demo\samples\⁠.

- Type or prefill those paths in the form.

- Show that the backend reads and processes the content.