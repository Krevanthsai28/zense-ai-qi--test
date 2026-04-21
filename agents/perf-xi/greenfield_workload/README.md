# Greenfield Predictive Performance Design Engine
## Layer 1 (RAG Ingestion) + Layer 2 (Retrieval-Driven Extraction)

---

## STEP-BY-STEP SETUP GUIDE

### Prerequisites
- Python 3.10 or higher
- 8 GB RAM minimum (for running local LLM)
- 10 GB free disk space (for model download)
- No API keys needed — everything runs locally on your laptop

---

### STEP 1: Install Python Dependencies

Open your terminal/command prompt in this project folder and run:

```bash
pip install -r requirements.txt
```

This installs:
- **langchain** + **langchain-community** — RAG orchestration framework
- **chromadb** — local vector database (no server needed, runs in-process)
- **ollama** — interface to run LLMs and embedding models locally on your machine
- **python-docx** — to read .docx BRD files
- **PyPDF2** — to read .pdf BRD files (if needed)
- **rich** — for nice terminal output

### STEP 2: Install Ollama (Local LLM — No API Key Needed)

Since you don't have OpenAI API access, we use **Ollama** which runs LLMs
completely on your laptop. No API key, no internet needed after setup.

**Windows:**
1. Go to https://ollama.com/download
2. Download and install the Windows installer
3. Open Command Prompt and run:
   ```bash
   ollama pull llama3.2
   ollama pull mxbai-embed-large
   ```
   This downloads the Llama 3.2 3B model (~2 GB) for extraction
   and the mxbai-embed-large model (~670 MB) for embeddings.
   Both run locally — no API keys, no HuggingFace needed.

**Mac:**
```bash
brew install ollama
ollama pull llama3.2
ollama pull mxbai-embed-large
```

**Linux:**
```bash
curl -fsSL https://ollama.com/install.sh | sh
ollama pull llama3.2
ollama pull mxbai-embed-large
```

**Verify Ollama is running:**
```bash
ollama list
```
You should see both `llama3.2` and `mxbai-embed-large` in the list.

> **NOTE:** If your laptop has 16 GB+ RAM, you can use a better model:
> `ollama pull llama3.1:8b` (4.7 GB download, much better extraction quality)
>
> Then update `config/settings.py` → change `MODEL_NAME = "llama3.1:8b"`

### STEP 3: Place Your BRD Document

Copy your BRD file (the Customer PM BRD or any .docx/.pdf) into the `docs/` folder:

```
greenfield_engine/
  docs/
    Customer_PM_BRD.docx    <-- place your BRD here
```

### STEP 4: Run the Pipeline

```bash
# Make sure Ollama is running first (open a separate terminal):
ollama serve

# Then run the pipeline:
python main.py --input docs/Customer_PM_BRD.docx
```

This will:
1. Read and chunk the BRD document (Layer 1)
2. Embed chunks and store in ChromaDB (Layer 1)
3. Run 7 targeted extraction queries (Layer 2)
4. Produce structured JSON output for each category (Layer 2)
5. Run completeness gap analysis (Layer 2)
6. Save all outputs to the `output/` folder

### STEP 5: Check Your Outputs

After the pipeline runs, check the `output/` folder:

```
output/
  extraction_report.json      <-- full structured extraction (all categories)
  gap_analysis.json           <-- completeness validation report
  personas.json               <-- extracted personas
  journeys.json               <-- extracted user journeys
  transactions.json           <-- extracted business transactions
  dependencies.json           <-- extracted integrations/dependencies
  volumetrics.json            <-- extracted traffic/volume numbers
  nfrs.json                   <-- extracted non-functional requirements
  assumptions.json            <-- extracted business assumptions
  extraction_summary.txt      <-- human-readable summary
```

---

## PROJECT STRUCTURE

```
greenfield_engine/
│
├── main.py                    # Entry point — runs the full L1 + L2 pipeline
├── requirements.txt           # Python dependencies
├── README.md                  # This file
│
├── config/
│   └── settings.py            # Configuration (model name, chunk sizes, paths)
│
├── layer1/
│   ├── __init__.py
│   ├── document_reader.py     # Reads .docx and .pdf files into raw text
│   ├── chunker.py             # Hybrid chunking (section + paragraph + overlap)
│   └── rag_store.py           # ChromaDB vector store (embed, index, query)
│
├── layer2/
│   ├── __init__.py
│   ├── extractor.py           # Multi-pass retrieval + LLM extraction engine
│   └── gap_analyzer.py        # Completeness validation and gap report
│
├── prompts/
│   ├── persona_extraction.txt
│   ├── journey_extraction.txt
│   ├── transaction_extraction.txt
│   ├── dependency_extraction.txt
│   ├── volumetric_extraction.txt
│   ├── nfr_extraction.txt
│   └── assumption_extraction.txt
│
├── schemas/
│   └── output_schema.json     # JSON schema for all extraction categories
│
├── output/                    # Generated outputs land here
│
├── docs/                      # Place your BRD files here
│
└── models/                    # ChromaDB persistent storage
```

---

## TROUBLESHOOTING

**"Ollama not found" error:**
- Make sure Ollama is installed and `ollama serve` is running in a separate terminal

**"Model not found" error:**
- Run `ollama pull llama3.2` for the LLM
- Run `ollama pull mxbai-embed-large` for the embedding model

**"Ollama embedding model 'mxbai-embed-large' not found" error:**
- The embedding model hasn't been pulled yet
- Run: `ollama pull mxbai-embed-large`

**Slow extraction (>5 min per category):**
- This is normal for the first run on CPU. Subsequent runs are faster.
- If too slow, use the smaller model: set `MODEL_NAME = "llama3.2:1b"` in settings.py

**ChromaDB errors:**
- Delete the `models/` folder and re-run. It will rebuild the vector store.

**Bad extraction quality:**
- Try the larger model: `ollama pull llama3.1:8b`
- Check if your BRD has clear section headings — the chunker relies on them

**SSL / certificate errors during pip install:**
- This project has NO HuggingFace dependency, so pip install should not hit SSL issues
- If pip itself is blocked, download wheels from pypi.org on an unrestricted network
