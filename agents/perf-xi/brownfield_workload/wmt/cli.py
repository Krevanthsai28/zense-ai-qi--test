import sys,os,time
sys.path.insert(0,r'C:\Users\loges\OneDrive\Desktop\Infra')
from wmt.config import load_config
from wmt.ingestion.elastic_connector import ElasticConnector
from wmt.ingestion.parsers.file_parsers import auto_parse
from wmt.analysis.transaction_engine import TransactionEngine
from wmt.analysis.persona_engine import PersonaEngine
from wmt.report.renderer import render_html

def run(source='elastic', config_path=None, input_file=None,
        start=None, end=None, output_dir=None):
    print('='*60)
    print('  WMT — Workload Modeling Tool')
    print('='*60)
    cfg = load_config(config_path or r'C:\Users\loges\OneDrive\Desktop\Infra\wmt.yaml')
    if start: cfg.elastic.start_time = start
    if end:   cfg.elastic.end_time   = end
    if output_dir: cfg.report.output_dir = output_dir
    t0 = time.time()
    source_info = {'source': source}
    if source == 'elastic':
        print(f'[WMT] Source: Elastic APM @ {cfg.elastic.host}')
        conn = ElasticConnector(cfg)
        if not conn.test_connection():
            print('[WMT] ERROR: Cannot connect to Elasticsearch. Check host and config.')
            return
        stats = conn.get_stats()
        print(f'[WMT] Index stats: {stats["total_docs"]:,} docs | {stats["unique_sessions"]:,} sessions | {stats["unique_users"]:,} users')
        print(f'[WMT] Time range: {stats["time_range"]["start"]} to {stats["time_range"]["end"]}')
        source_info.update(stats)
        records = conn.fetch()
    elif source == 'file':
        fp = input_file or cfg.input_file
        if not fp:
            print('[WMT] ERROR: No input file specified. Use --input or set input_file in wmt.yaml')
            return
        print(f'[WMT] Source: File — {fp}')
        records = auto_parse(fp, cfg.analysis.idle_timeout_minutes)
        source_info['input_file'] = fp
    else:
        print(f'[WMT] ERROR: Unknown source "{source}". Use elastic or file.')
        return
    print(f'[WMT] Loaded {len(records):,} records in {time.time()-t0:.1f}s')
    print()
    print('[WMT] Running Transaction Engine...')
    tx_engine = TransactionEngine(bot_filter=cfg.analysis.bot_filter_enabled)
    tx_model  = tx_engine.run(records)
    print(f'  Load shape  : {tx_model.load_shape}')
    print(f'  Mean TPS    : {tx_model.overall_tps_mean:.3f}')
    print(f'  Peak TPS    : {tx_model.overall_tps_peak:.3f}')
    print(f'  Peak hour   : {tx_model.peak_hour:02d}:00')
    print(f'  Bots filtered: {tx_model.bot_records:,}')
    print(f'  Endpoints   : {len(tx_model.endpoints)}')
    print()
    print('[WMT] Running Persona Engine...')
    p_engine   = PersonaEngine(
        min_k=cfg.analysis.persona_min_k,
        max_k=cfg.analysis.persona_max_k,
        min_session_len=cfg.analysis.min_session_length,
        bot_filter=cfg.analysis.bot_filter_enabled
    )
    p_model = p_engine.run(records)
    if p_model.available:
        print(f'  Sessions    : {p_model.total_sessions:,}')
        print(f'  Personas    : {len(p_model.personas)}')
        print(f'  Signal used : {p_model.signal_used}')
        print(f'  Coverage    : {p_model.session_coverage:.1f}%')
        total_vu = sum(p.concurrency_vu for p in p_model.personas)
        print(f'  Total VUs   : {total_vu}')
    else:
        print(f'  Persona model unavailable: {p_model.unavailable_reason}')
    print()
    print('[WMT] Generating HTML report...')
    report_path = render_html(tx_model, p_model, source_info, cfg.report.output_dir)
    print(f'[WMT] Report ready: {report_path}')
    print(f'[WMT] Total time: {time.time()-t0:.1f}s')
    print('='*60)
    return report_path

if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description='WMT Workload Modeling Tool')
    parser.add_argument('--source',  default='elastic', choices=['elastic','file'])
    parser.add_argument('--config',  default=None)
    parser.add_argument('--input',   default=None, help='Input file path (for --source file)')
    parser.add_argument('--start',   default=None, help='Start time e.g. now-15d')
    parser.add_argument('--end',     default=None, help='End time e.g. now')
    parser.add_argument('--output',  default=None, help='Output directory for report')
    args = parser.parse_args()
    run(source=args.source, config_path=args.config,
        input_file=args.input, start=args.start,
        end=args.end, output_dir=args.output)
