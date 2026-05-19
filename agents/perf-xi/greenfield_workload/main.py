"""
Greenfield Predictive Performance Design Engine
================================================
Main entry point — runs Layer 1 (RAG Ingestion) + Layer 2 (Extraction) pipeline.

Usage:
    python main.py --input docs/Customer_PM_BRD.docx
    python main.py --input docs/Customer_PM_BRD.docx --reset
    python main.py --input docs/Customer_PM_BRD.docx --category personas
"""

import argparse
import os
import sys
import time
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple, cast

# Add project root to path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from rich.console import Console
from rich.panel import Panel
from rich.table import Table

from config.settings import EXTRACTION_CATEGORIES, OUTPUT_DIR

_BASE_DIR = os.path.dirname(os.path.abspath(__file__))
from layer0.domain_classifier import classify_brd
from layer1.document_reader import read_document
from layer1.chunker import chunk_sections
from layer1.rag_store import RAGStore, detect_domain_from_sections, detect_domain
from layer2.llm_client import LLMClient
from layer2.extractor import ExtractionEngine
from layer2.gap_analyzer import analyze_gaps, save_gap_report
from layer3.pattern_mapper import PatternMapper
from layer3.assumption_engine import AssumptionEngine
from layer4.workload_engine import WorkloadEngine
from layer5.test_strategy import TestStrategyGenerator
from layer5.explainability import ExplainabilityEngine

console = Console()


def print_banner():
    console.print(Panel.fit(
        "[bold white]Greenfield Predictive Performance Design Engine[/]\n"
        "[cyan]Layer 0: Domain Classifier  →  Layer 1: RAG Ingestion  →  Layer 2: Extraction[/]\n"
        "[dim]CPM-aligned Dual-Path Workload Modeling (PATH A: Transactional | PATH B: Catalogue)[/]",
        border_style="blue",
        padding=(1, 4),
    ))
    console.print()


def run_layer0(
    sections: List[Any],
    domain: str = "generic",
    llm_client: Optional[LLMClient] = None,
) -> Dict[str, Any]:
    """
    LAYER 0 — BRD Pre-flight Domain & Geography Classifier (Step 0 of CPM pipeline).

    Classifies:
      - portal_type  : transactional_application | catalogue_ecommerce | admin_portal | generic
      - geography    : india | uk | usa | south_africa | generic
      - operational_users : agent/analyst/admin headcounts (or defaults)
      - peak_concentration : geography-aware peak hour fraction
      - india_api_ceiling  : UIDAI eKYC rate limit flag

    Layer 1 domain detection (keyword-based, used for RAG chunk tagging) is passed in
    as `domain` so Layer 0 can enrich it with portal_type and geography without
    re-running keyword detection.
    """
    console.rule("[bold blue]LAYER 0 — BRD Pre-flight Domain & Geography Classifier[/]")
    console.print()

    start = time.time()
    classification = classify_brd(sections, llm_client=llm_client, domain=domain)
    elapsed = time.time() - start

    # Display classification results
    clf_table = Table(title="Domain Classification (Step 0)", show_lines=False, padding=(0, 2))
    clf_table.add_column("Dimension",   style="bold cyan", min_width=25)
    clf_table.add_column("Value",       style="white",     min_width=35)
    clf_table.add_column("Confidence",  style="dim",       min_width=10)

    clf_table.add_row("Application Type",    classification.get("application_type", "Context-Driven Application"),   "—")
    clf_table.add_row("Domain (Enterprise)", classification.get("mapped_domain",    "Unknown (Needs Review)"),        "—")
    clf_table.add_row("Sub-Domain",          classification.get("detected_subdomain", "Unknown / Generic"),           "—")
    clf_table.add_row("Portal Type",         classification["portal_type"],                                           classification["portal_type_confidence"])
    clf_table.add_row("Geography",           classification["geography_display"],                                      "—")
    clf_table.add_row("Peak Concentration",  f"{classification['peak_concentration']:.0%} of daily traffic in peak hour", "—")
    clf_table.add_row("UIDAI eKYC",          classification.get("uidai_ekyc_applicable", "Not Applicable"),            "—")

    routing_display = classification.get("algorithm_routing", "")
    if "Path A" in routing_display:
        routing_cell = f"[green]{routing_display}[/]"
    else:
        routing_cell = f"[cyan]{routing_display}[/]"
    clf_table.add_row("Algorithm Routing", routing_cell, "—")
    console.print(clf_table)
    console.print()

    # Operational users
    op_users = classification.get("operational_users", [])
    if op_users:
        op_table = Table(title="Operational User Tier", show_lines=False, padding=(0, 2))
        op_table.add_column("Role", style="cyan")
        op_table.add_column("Concurrent", justify="right")
        op_table.add_column("Provenance", style="dim")
        for u in op_users:
            op_table.add_row(u["role"], str(u["concurrent"]), u.get("provenance", "—"))
        op_table.add_row(
            "[bold]TOTAL[/]",
            f"[bold]{classification['operational_users_total_cu']}[/]",
            "",
        )
        console.print(op_table)
        console.print()
    else:
        console.print("  [dim]No operational user tier identified (non-transactional portal or headcounts not found)[/]")
        console.print()

    console.print(f"  ✓ Classification complete in {elapsed:.1f}s")
    console.print()
    return classification


def run_layer1(
    filepath: str,
    reset: bool = False,
    chroma_dir: Optional[str] = None,
    run_id: Optional[str] = None,
) -> Tuple[RAGStore, List[Any]]:
    """
    LAYER 1: Input Intake + RAG Ingestion
    1. Read document
    2. Detect domain from document content
    3. Chunk with hybrid strategy (domain + run_id metadata on every chunk)
    4. Embed and index into isolated current_run ChromaDB collection
    """
    if run_id is None:
        run_id = str(uuid.uuid4())[:8]
    console.rule("[bold blue]LAYER 1 — Input Intake & RAG Ingestion[/]")
    console.print()

    # Step 1: Read document
    console.print(f"[bold]Step 1:[/] Reading document: [cyan]{filepath}[/]")
    start = time.time()
    sections = read_document(filepath)
    read_time = time.time() - start
    console.print(f"  ✓ Extracted [green]{len(sections)}[/] sections in {read_time:.1f}s")
    console.print()

    # Step 1b: Domain detection (NEW — prevents stale-domain contamination)
    domain = detect_domain_from_sections(sections)
    console.print(f"  [bold]Detected domain:[/] [magenta]{domain}[/] | run_id: [dim]{run_id}[/]")
    console.print()

    # Show sections found
    section_table = Table(title="Document Sections Found", show_lines=False, padding=(0, 2))
    section_table.add_column("#", style="dim", width=4)
    section_table.add_column("Section Heading", style="cyan", min_width=40)
    section_table.add_column("Characters", justify="right", style="green")
    for s in sections:
        section_table.add_row(str(s.section_number), s.heading[:60], str(len(s.content)))
    console.print(section_table)
    console.print()

    # Step 2: Chunk (pass run_id + domain so every chunk is tagged)
    console.print("[bold]Step 2:[/] Chunking with hybrid strategy (section + paragraph)")
    start = time.time()
    chunks = chunk_sections(sections, run_id=run_id, domain=domain)
    chunk_time = time.time() - start

    section_chunks = [c for c in chunks if c.chunk_type == "section"]
    para_chunks = [c for c in chunks if c.chunk_type == "paragraph"]
    console.print(f"  ✓ Created [green]{len(chunks)}[/] total chunks in {chunk_time:.1f}s")
    console.print(f"    Section-level: [yellow]{len(section_chunks)}[/]  |  Paragraph-level: [yellow]{len(para_chunks)}[/]")
    console.print()

    # Step 3: Embed and index into isolated current_run collection
    console.print("[bold]Step 3:[/] Embedding chunks and indexing into RAG vector store")
    start = time.time()
    rag = RAGStore(reset=reset, chroma_dir=chroma_dir, run_id=run_id, domain=domain)
    indexed = rag.index_chunks(chunks)
    index_time = time.time() - start
    console.print(f"  ✓ Indexed [green]{indexed}[/] chunks into ChromaDB in {index_time:.1f}s")
    console.print()

    # Show RAG stats
    stats = rag.get_stats()
    console.print(f"  Vector Store: [dim]{stats['total_chunks']} chunks | "
                  f"Collection: {stats['collection_name']} | "
                  f"Domain: {stats['active_domain']} | "
                  f"Model: {stats['embedding_model']} | "
                  f"DB: {stats['persist_directory']}[/]")
    console.print()

    return rag, sections


def run_layer2(rag: RAGStore, categories: Optional[List[str]] = None, llm_client: Optional[LLMClient] = None, output_dir: Optional[str] = None) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """
    LAYER 2: Retrieval-Driven Extraction + Gap Analysis
    1. Multi-pass RAG queries per category
    2. Rule-based extraction + optional LLM enrichment via Anthropic
    3. Completeness gap analysis
    """
    console.rule("[bold blue]LAYER 2 — Retrieval-Driven Extraction[/]")
    console.print()

    if categories is None:
        categories = EXTRACTION_CATEGORIES

    llm = llm_client or LLMClient()
    engine = ExtractionEngine(rag, llm_client=llm, output_dir=output_dir)
    if llm.is_available():
        console.print(f"[bold]Extraction engine ready:[/] hybrid mode (rules + LLM normalization via {llm.model})\n")
    else:
        console.print("[bold]Extraction engine ready:[/] [yellow]rule-based mode (no LLM configured — retrieval + rules only)[/]\n")

    # Run extractions
    results: Dict[str, Dict[str, Any]] = {}
    total = len(categories)

    for i, category in enumerate(categories, 1):
        console.print(f"[bold]Extracting [{i}/{total}]:[/] [cyan]{category.upper()}[/]")
        console.print(f"  Querying RAG store with {len(rag.multi_query.__func__.__code__.co_varnames)} targeted queries...")

        start = time.time()
        try:
            result = engine.extract_category(category)
            elapsed = time.time() - start
            results[category] = result

            # Display result summary
            status = result.get("status", "UNKNOWN")
            chunks = result.get("chunks_retrieved", 0)
            relevance = result.get("avg_relevance", 0)
            data = result.get("data", [])
            item_count = len(cast(List[Any], data)) if isinstance(data, list) else 1

            status_color = "green" if status == "EXTRACTED" else "red"
            llm_tag = " [cyan][LLM][/]" if result.get("llm_enriched") else ""
            console.print(f"  ✓ Status: [{status_color}]{status}[/]{llm_tag} | "
                          f"Chunks: {chunks} | "
                          f"Relevance: {relevance:.2f} | "
                          f"Items: {item_count} | "
                          f"Time: {elapsed:.1f}s")

        except Exception as e:
            elapsed = time.time() - start
            console.print(f"  [red]✗ Extraction failed: {e}[/] ({elapsed:.1f}s)")
            results[category] = {
                "category": category,
                "status": "ERROR",
                "data": [],
                "chunks_retrieved": 0,
                "source_sections": [],
                "error": str(e),
            }

        console.print()

    # Save extraction results
    console.print("[bold]Saving extraction results...[/]")
    _output_paths = engine.save_results(results)
    console.print(f"  ✓ Results saved to [cyan]{engine.output_dir}/[/]")
    console.print()

    # Run gap analysis
    console.rule("[bold blue]GAP ANALYSIS — Completeness Validation[/]")
    console.print()

    gap_report = analyze_gaps(results)
    gap_path = save_gap_report(gap_report, output_dir=output_dir)

    # Display gap analysis table
    gap_table = Table(title="Extraction Completeness Report", show_lines=True, padding=(0, 1))
    gap_table.add_column("Category", style="bold", min_width=15)
    gap_table.add_column("Quality", justify="center", min_width=8)
    gap_table.add_column("Items", justify="center", width=6)
    gap_table.add_column("Min Expected", justify="center", width=12)
    gap_table.add_column("Relevance", justify="center", width=10)
    gap_table.add_column("Action", min_width=30)

    for cat, info in gap_report["categories"].items():
        quality = info["quality"]
        if quality == "GREEN":
            q_display = "[green]● GREEN[/]"
        elif quality == "AMBER":
            q_display = "[yellow]● AMBER[/]"
        else:
            q_display = "[red]● RED[/]"

        gap_table.add_row(
            cat.upper(),
            q_display,
            str(info["items_extracted"]),
            str(info["minimum_expected"]),
            f"{info['avg_relevance']:.2f}",
            info["action"][:80] + ("..." if len(info["action"]) > 80 else ""),
        )

    console.print(gap_table)
    console.print()

    # Summary
    summary = gap_report["summary"]
    console.print(Panel(
        f"[bold]Overall Completeness:[/] {summary['overall_completeness']}\n"
        f"[bold]Completeness Score:[/]  {summary['completeness_score']}%\n"
        f"[green]GREEN: {summary['green']}[/]  |  "
        f"[yellow]AMBER: {summary['amber']}[/]  |  "
        f"[red]RED: {summary['red']}[/]  |  "
        f"Total: {summary['total_categories']}",
        title="Gap Analysis Summary",
        border_style="blue",
    ))
    console.print()

    console.print(f"[dim]Gap report saved: {gap_path}[/]")
    console.print()

    return results, gap_report


def run_layer3(extraction_results: Dict[str, Any], gap_report: Dict[str, Any], output_dir: Optional[str] = None, domain: str = "generic") -> Dict[str, Any]:
    """
    LAYER 3: Pattern Mapping + Assumption Management
    3a. PatternMapper  — classify app into workload archetypes
    3b. AssumptionEngine — build provenance-tagged assumption register
    """
    console.rule("[bold blue]LAYER 3 — Pattern Mapping & Assumption Management[/]")
    console.print()

    # ── 3a: Pattern Mapping ──────────────────────────────────────────────────
    console.print("[bold]Step 3a:[/] Running Pattern Mapping Engine...")
    start = time.time()
    mapper = PatternMapper(extraction_results, output_dir=output_dir)
    pattern_report = mapper.run()
    pattern_path = mapper.save_report(pattern_report)
    elapsed = time.time() - start

    primary = pattern_report["summary"]
    console.print(
        f"  ✓ Primary Pattern:   [cyan]{primary['primary_pattern_name']}[/] "
        f"([green]{primary['primary_confidence_label']}[/] — "
        f"{primary['primary_confidence']:.1%}) in {elapsed:.1f}s"
    )
    console.print(f"  [dim]{primary['classification_note']}[/]")
    console.print()

    # Show pattern workload characteristics table
    if pattern_report["primary_pattern"]:
        wl = pattern_report["primary_pattern"]["workload_characteristics"]
        wl_table = Table(
            title=f"Workload Characteristics — {primary['primary_pattern_name']}",
            show_lines=False, padding=(0, 2),
        )
        wl_table.add_column("Characteristic", style="bold cyan", min_width=25)
        wl_table.add_column("Value", style="white", min_width=45)
        for k, v in wl.items():
            label = k.replace("_", " ").title()
            if isinstance(v, list):
                v = ", ".join(str(item) for item in cast(List[Any], v))
            wl_table.add_row(label, str(v))
        console.print(wl_table)
        console.print()

    # ── 3b: Assumption Management ────────────────────────────────────────────
    console.print("[bold]Step 3b:[/] Running Assumption Management Engine...")
    start = time.time()
    assumption_engine = AssumptionEngine(extraction_results, gap_report, output_dir=output_dir, domain=domain)
    register = assumption_engine.run()
    reg_path = assumption_engine.save_register(register)
    review_path = assumption_engine.save_review_sheet()
    elapsed = time.time() - start

    summary = register["summary"]
    console.print(
        f"  ✓ Assumptions registered: [green]{summary['total_assumptions']}[/] "
        f"in {elapsed:.1f}s"
    )
    console.print(f"  ✓ Register status: [cyan]{summary['register_status']}[/]")
    console.print()

    # Show assumption summary table
    prov_table = Table(
        title="Assumption Register — Provenance Breakdown",
        show_lines=False, padding=(0, 2),
    )
    prov_table.add_column("Provenance", style="bold", min_width=25)
    prov_table.add_column("Count", justify="center", width=8)
    prov_table.add_column("Description", style="dim", min_width=40)
    prov_descriptions = {
        "BUSINESS_INPUT":      "Directly stated in BRD",
        "RAG_EXTRACTED":       "Extracted from BRD via RAG retrieval",
        "SME_CONFIRMED":       "Confirmed by subject matter expert",
        "BENCHMARK_DEFAULT":   "Applied from benchmark library (labelled)",
        "ARCHITECT_OVERRIDE":  "Manually overridden by architect",
    }
    for prov, count in summary["by_provenance"].items():
        prov_table.add_row(prov, str(count), prov_descriptions.get(prov, ""))
    console.print(prov_table)
    console.print()

    # Flagged review items
    flagged = assumption_engine.get_flagged_for_review()
    if flagged:
        console.print(Panel(
            f"[bold yellow]⚠  {len(flagged)} assumption(s) require architect review[/]\n"
            + "\n".join(
                f"  [{a['assumption_id']}] {a['name']} — "
                f"[dim]{a['value']}[/] ({a['provenance']})"
                for a in flagged[:8]
            )
            + (f"\n  ... and {len(flagged) - 8} more (see review_required.json)" if len(flagged) > 8 else ""),
            title="Review Required",
            border_style="yellow",
        ))
        console.print()

    console.print(f"[dim]Pattern report saved: {pattern_path}[/]")
    console.print(f"[dim]Assumption register saved: {reg_path}[/]")
    console.print(f"[dim]Review sheet saved: {review_path}[/]")
    console.print()

    return {"pattern_report": pattern_report, "assumption_register": register}


def run_layer4_5(
    assumption_register: Dict[str, Any],
    pattern_report: Dict[str, Any],
    extraction_results: Dict[str, Any],
    gap_report: Dict[str, Any],
    rag_store: Any,
    llm_client: Optional[LLMClient] = None,
    output_dir: Optional[str] = None,
    domain_classification: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    LAYER 4: Predictive Workload Engine
    LAYER 5a: Performance Test Strategy Generator
    LAYER 5b: Explainability & Confidence Engine (LLM-enhanced when key set)
    """
    # ── Layer 4 ───────────────────────────────────────────────────────────────
    console.rule("[bold blue]LAYER 4 — Predictive Workload Engine[/]")
    console.print()
    console.print("[bold]Running workload calculations...[/]")
    start = time.time()

    _clf = domain_classification or {}
    engine = WorkloadEngine(
        assumption_register, pattern_report,
        output_dir=output_dir,
        extraction_results=extraction_results,
        domain=getattr(rag_store, "_domain", "generic"),
        portal_type=_clf.get("portal_type", "generic"),
        geography=_clf.get("geography", "generic"),
        operational_users=_clf.get("operational_users", []),
        india_api_ceiling=_clf.get("india_api_ceiling", False),
        domain_classification=_clf,
    )
    workload_model = engine.run()
    _wl_path = engine.save_model(workload_model)
    elapsed = time.time() - start

    tps = workload_model.get("tps_bands", {}).get("system_tps", {})
    conc = workload_model.get("concurrency_model", {}).get("concurrent_sessions", {})
    camp = workload_model.get("campaign_scenario", {}).get("campaign_tps", {})

    console.print(f"  ✓ Workload model complete in {elapsed:.1f}s")
    console.print(f"  Peak TPS: [green]{tps.get('peak', 0):.1f}[/]  |  "
                  f"Peak Concurrent: [green]{conc.get('high', 0):,}[/]  |  "
                  f"Campaign TPS: [green]{camp.get('high', 0):.1f}[/]")
    console.print()

    wl_table = Table(title="TPS Bands — System Level", show_lines=False, padding=(0,2))
    wl_table.add_column("Metric", style="cyan")
    wl_table.add_column("Min", justify="right")
    wl_table.add_column("Avg", justify="right")
    wl_table.add_column("Peak", justify="right", style="green")
    wl_table.add_row("System TPS",
                     str(tps.get("min", 0)),
                     str(tps.get("avg", 0)),
                     str(tps.get("peak", 0)))
    wl_table.add_row("Concurrent Sessions",
                     "—",
                     str(conc.get("mid", 0)),
                     str(conc.get("high", 0)))
    console.print(wl_table)
    console.print()

    # ── Layer 5a ──────────────────────────────────────────────────────────────
    console.rule("[bold blue]LAYER 5a — Performance Test Strategy Generator[/]")
    console.print()
    console.print("[bold]Generating test scenario catalogue...[/]")
    start = time.time()

    strategy_gen = TestStrategyGenerator(workload_model, pattern_report, extraction_results=extraction_results, output_dir=output_dir)
    test_strategy = strategy_gen.run()
    _ts_path = strategy_gen.save_strategy(test_strategy)
    elapsed = time.time() - start

    ts_summary = test_strategy.get("summary", {})
    console.print(f"  ✓ {ts_summary.get('total_scenarios', 0)} test scenarios generated in {elapsed:.1f}s")
    console.print(f"  Estimated test duration: [cyan]{ts_summary.get('estimated_total_duration_hours', 0):.1f} hours[/]")
    console.print()

    ts_table = Table(title="Test Scenario Catalogue", show_lines=True, padding=(0,1))
    ts_table.add_column("ID", style="dim", width=8)
    ts_table.add_column("Scenario", style="bold cyan", min_width=30)
    ts_table.add_column("Type", min_width=15)
    ts_table.add_column("TPS Target", justify="right")
    ts_table.add_column("Concurrency", justify="right")
    ts_table.add_column("Duration", justify="right")
    ts_table.add_column("Criticality", justify="center")

    for s in test_strategy.get("scenarios", []):
        wp = s.get("workload_profile", {})
        crit = "⭐" * s["criticality"]
        ts_table.add_row(
            s["scenario_id"],
            s["name"],
            s["type"].replace("_", " ").title(),
            str(wp.get("target_tps", "—")),
            f"{wp.get('target_concurrent_users', 0):,}",
            f"{wp.get('sustain_minutes', 0)} min",
            crit,
        )
    console.print(ts_table)
    console.print()

    # ── Layer 5b — Explainability & Confidence Engine ─────────────────────
    llm = llm_client or LLMClient()
    console.rule(f"[bold blue]LAYER 5b — Explainability & Confidence Engine (LLM: {llm.model})[/]")
    console.print()
    console.print(f"[bold]Generating explainability report with LLM narrative ({llm.model})...[/]")
    start = time.time()
    try:
        expl_engine = ExplainabilityEngine(
            extraction_results=extraction_results,
            gap_report=gap_report,
            pattern_report=pattern_report,
            assumption_register=assumption_register,
            workload_model=workload_model,
            test_strategy=test_strategy,
            rag_store=rag_store,
            llm_client=llm,
            output_dir=output_dir,
        )
        expl_report = expl_engine.run()
        expl_path   = expl_engine.save_report(expl_report)
        elapsed     = time.time() - start
        overall_conf = expl_report.get("confidence_scores", {}).get("overall", {})
        console.print(f"  ✓ Report generated in {elapsed:.1f}s")
        console.print(
            f"  Overall Confidence: [cyan]{overall_conf.get('label','—')}[/] "
            f"({overall_conf.get('score', 0):.0%})  |  "
            f"BRD coverage: {overall_conf.get('brd_coverage_pct', 0):.0f}%  |  "
            f"Benchmark defaults: {overall_conf.get('benchmark_defaults_pct', 0):.0f}%"
        )
        console.print(f"  [dim]Plain-text report: {expl_path}[/]")
    except Exception as e:
        import traceback
        console.print(f"[bold red]  ✗ Explainability report failed: {e}[/]")
        console.print(f"[dim]{traceback.format_exc()}[/]")
        expl_report = {}

    console.print()

    return {
        "workload_model": workload_model,
        "test_strategy": test_strategy,
        "explainability_report": expl_report,
    }


def print_output_summary(output_dir: Optional[str] = None):
    """Show final output file listing."""
    out = output_dir or OUTPUT_DIR
    console.rule("[bold green]PIPELINE COMPLETE — Output Files[/]")
    console.print()
    console.print(f"  Run output directory: [cyan]{out}[/]")
    console.print()

    if os.path.exists(out):
        file_table = Table(show_lines=False, padding=(0, 2))
        file_table.add_column("File", style="cyan", min_width=30)
        file_table.add_column("Size", justify="right", style="green")
        file_table.add_column("Description", style="dim")

        descriptions = {
            "extraction_report.json":    "Full extraction results (all categories combined)",
            "gap_analysis.json":         "Completeness validation report (RED/AMBER/GREEN)",
            "pattern_report.json":       "Layer 3a: Workload archetype + application type",
            "assumption_register.json":  "Layer 3b: Full assumption register with provenance tags",
            "review_required.json":      "Layer 3b: Assumptions flagged for architect review",
            "workload_model.json":       "Layer 4: Full workload model (TPS, concurrency, campaign)",
            "test_strategy.json":        "Layer 5a: Prioritised performance test scenario catalogue",
            "explainability_report.txt": "Layer 5b: Justification and confidence report (plain text)",
            "architect_overrides.json":  "Layer 6: Architect assumption overrides",
            "architect_approval.json":   "Layer 6: Architect approval record",
            "extraction_summary.txt":    "Human-readable summary of all extractions",
            "user_roles.json":           "Extracted user roles",
            "journeys.json":             "Extracted user journeys",
            "transactions.json":         "Extracted business transactions",
            "dependencies.json":         "Extracted external integrations",
            "volumetrics.json":          "Extracted traffic/volume metrics",
            "nfrs.json":                 "Extracted non-functional requirements",
            "assumptions.json":          "Extracted business assumptions",
        }

        for filename in sorted(os.listdir(out)):
            filepath = os.path.join(out, filename)
            if not os.path.isfile(filepath):
                continue
            size = os.path.getsize(filepath)
            size_str = f"{size:,} bytes" if size < 1024 else f"{size/1024:.1f} KB"
            desc = descriptions.get(filename, "")
            file_table.add_row(filename, size_str, desc)

        console.print(file_table)
    console.print()

    console.print(Panel(
        "[bold]Next steps:[/]\n"
        "1. Check gap_analysis.json — RED/AMBER categories need review\n"
        "2. Open assumption_register.json — confirm benchmark defaults\n"
        "3. Review workload_model.json — validate TPS and concurrency numbers\n"
        "4. Check test_strategy.json — confirm scenario catalogue\n"
        "5. Launch Streamlit: [cyan]streamlit run layer6/app.py[/]",
        title="What To Do Now",
        border_style="green",
    ))


def main():
    parser = argparse.ArgumentParser(
        description="Greenfield Predictive Performance Design Engine — Full Pipeline (Layers 1–6)"
    )
    parser.add_argument(
        "--input", "-i",
        required=True,
        help="Path to BRD document (.docx, .pdf, or .txt)"
    )
    parser.add_argument(
        "--reset", "-r",
        action="store_true",
        help="Reset the vector store before ingestion (clears previous data)"
    )
    parser.add_argument(
        "--category", "-c",
        choices=EXTRACTION_CATEGORIES,
        help="Run extraction for a single category only (for testing)"
    )
    parser.add_argument(
        "--layer1-only",
        action="store_true",
        help="Run only Layer 1 (ingestion) without extraction"
    )
    parser.add_argument(
        "--layer2-only",
        action="store_true",
        help="Run Layer 1 + Layer 2 only, skip Layer 3 (pattern mapping + assumptions)"
    )
    parser.add_argument(
        "--layer3-only",
        action="store_true",
        help="Run Layers 1–3 only, skip Layer 4+ (workload + test strategy + explainability)"
    )
    parser.add_argument(
        "--api-key", "-k",
        default="",
        help="Anthropic API key (overrides ANTHROPIC_API_KEY env var)"
    )

    args = parser.parse_args()

    # Validate input file
    if not os.path.exists(args.input):
        console.print(f"[bold red]Error:[/] File not found: {args.input}")
        sys.exit(1)

    # ── Derive run-scoped paths ───────────────────────────────────────────────
    # Output is stored NEXT TO the input file so every document has its own
    # dedicated output folder:
    #   /path/to/my_healthcare_brd.docx
    #   /path/to/my_healthcare_brd_output/        ← extraction results live here
    #
    # ChromaDB vectors remain inside the project (models/chromadb/) keyed by
    # run_id so different runs on the same document don't share stale vectors.
    _input_path  = Path(args.input).resolve()
    _input_stem  = _input_path.stem.replace(" ", "_")[:40]
    _run_id      = datetime.now().strftime("%Y%m%d_%H%M%S") + "_" + _input_stem
    run_output_dir = str(_input_path.parent / f"{_input_path.stem}_output")
    run_chroma_dir = os.path.join(_BASE_DIR, "models", "chromadb", _run_id)
    os.makedirs(run_output_dir, exist_ok=True)
    os.makedirs(run_chroma_dir, exist_ok=True)
    console.print(f"[dim]Run ID : {_run_id}[/]")
    console.print(f"[dim]Output : {run_output_dir}  (sibling of input file)[/]")
    console.print(f"[dim]Vectors: {run_chroma_dir}[/]")
    console.print()

    # Initialise LLM client — required for the full pipeline
    if args.api_key:
        os.environ["ANTHROPIC_API_KEY"] = args.api_key
    llm_client = LLMClient()
    if not llm_client.is_available():
        console.print(
            "[bold red]Error:[/] Anthropic API key is required.\n"
            "  Set it via:  export ANTHROPIC_API_KEY=sk-ant-...\n"
            "  Or pass it:  python main.py --input BRD.docx --api-key sk-ant-..."
        )
        sys.exit(1)
    console.print(f"[green]✓ LLM ready:[/] {llm_client.model}")
    console.print()

    print_banner()

    pipeline_start = time.time()

    # Layer 1
    rag, _sections = run_layer1(args.input, reset=args.reset, chroma_dir=run_chroma_dir)
    if args.layer1_only:
        console.print("[yellow]Layer 1 complete. Skipping Layer 2 (--layer1-only flag).[/]")
        return

    # Layer 0 — domain/geography/portal classification (runs after Layer 1 so sections are available)
    domain_classification = run_layer0(_sections, domain=rag._domain, llm_client=llm_client)

    # Layer 2
    categories = [args.category] if args.category else None
    results, gap_report = run_layer2(rag, categories, llm_client=llm_client, output_dir=run_output_dir)
    if args.layer2_only:
        console.print("[yellow]Layer 2 complete. Skipping Layer 3 (--layer2-only flag).[/]")
        console.print(f"\n[dim]Total pipeline time: {time.time()-pipeline_start:.1f}s[/]\n")
        print_output_summary(run_output_dir)
        return

    # ── Domain refinement pass ────────────────────────────────────────────────
    # Layer 1 uses keyword matching on raw text; intro pages / TOC can dilute
    # the signal and produce a false 'generic' result.  After Layer 2, the LLM
    # has already extracted structured content (roles, journeys, transactions)
    # which contains dense domain vocabulary.  If Layer 1 still returned
    # 'generic', re-run domain detection over that richer sample.
    _active_domain = rag._domain
    if _active_domain == "generic":
        _extr_parts: List[str] = []
        for _cat in ("user_roles", "journeys", "transactions", "dependencies", "assumptions"):
            for _item in (results.get(_cat, {}).get("data") or [])[:15]:
                if isinstance(_item, dict):
                    _extr_parts.append(" ".join(str(v) for v in _item.values()))
        _extr_sample = " ".join(_extr_parts)[:20000]
        if _extr_sample.strip():
            _refined = detect_domain(_extr_sample)
            if _refined != "generic":
                _active_domain = _refined
                rag._domain = _refined  # propagate to Layer 4/5 via rag_store
                console.print(
                    f"  [bold]Domain refined from extracted content:[/] "
                    f"[magenta]{_refined}[/] "
                    f"[dim](Layer 1 raw-text scan returned 'generic')[/]"
                )
                console.print()

    # Layer 3
    layer3_out = run_layer3(results, gap_report, output_dir=run_output_dir, domain=_active_domain)
    if args.layer3_only:
        console.print("[yellow]Layer 3 complete. Skipping Layers 4–5 (--layer3-only flag).[/]")
        console.print(f"\n[dim]Total pipeline time: {time.time()-pipeline_start:.1f}s[/]\n")
        print_output_summary(run_output_dir)
        return

    # Layers 4 + 5
    run_layer4_5(
        layer3_out["assumption_register"],
        layer3_out["pattern_report"],
        results,
        gap_report,
        rag,
        llm_client=llm_client,
        output_dir=run_output_dir,
        domain_classification=domain_classification,
    )

    console.print(f"\n[dim]Total pipeline time: {time.time()-pipeline_start:.1f}s[/]\n")
    print_output_summary(run_output_dir)


if __name__ == "__main__":
    main()
