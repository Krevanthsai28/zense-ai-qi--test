from typing import List
import sys
sys.path.insert(0,r'C:\Users\loges\OneDrive\Desktop\Infra')
from elasticsearch import Elasticsearch
from wmt.config import WMTConfig
from wmt.models.trace_record import TraceRecord
from wmt.normalizer.normalizer import normalize_elastic,SignalResolver

class ElasticConnector:
    def __init__(self, cfg: WMTConfig):
        self.cfg = cfg
        kwargs = {'request_timeout': 120}
        if cfg.elastic.api_key:
            kwargs['api_key'] = cfg.elastic.api_key
        self.es  = Elasticsearch(cfg.elastic.host, **kwargs)
        self.resolver = SignalResolver(cfg.analysis.idle_timeout_minutes)

    def test_connection(self) -> bool:
        try:
            info = self.es.info()
            print(f'[Elastic] Connected — cluster: {info["cluster_name"]} v{info["version"]["number"]}')
            return True
        except Exception as e:
            print(f'[Elastic] Connection failed: {e}')
            return False

    def get_stats(self) -> dict:
        cfg = self.cfg.elastic
        result = self.es.search(index=cfg.index_pattern, body={
            'size': 0,
            'aggs': {
                'endpoints': {'terms': {'field':'transaction.name','size':50}},
                'sessions':  {'cardinality': {'field':'transaction.session.id'}},
                'users':     {'cardinality': {'field':'user.id'}},
                'min_ts':    {'min': {'field':'@timestamp'}},
                'max_ts':    {'max': {'field':'@timestamp'}},
            }
        })
        aggs = result['aggregations']
        return {
            'total_docs':       result['hits']['total']['value'],
            'unique_endpoints': [b['key'] for b in aggs['endpoints']['buckets']],
            'endpoint_counts':  {b['key']:b['doc_count'] for b in aggs['endpoints']['buckets']},
            'unique_sessions':  aggs['sessions']['value'],
            'unique_users':     aggs['users']['value'],
            'time_range': {
                'start': aggs['min_ts'].get('value_as_string','N/A'),
                'end':   aggs['max_ts'].get('value_as_string','N/A'),
            }
        }

    def fetch(self) -> List[TraceRecord]:
        cfg       = self.cfg.elastic
        records   = []
        total_raw = 0
        query = {
            'bool': {
                'filter': [
                    {'term':  {'processor.event': 'transaction'}},
                    {'range': {'@timestamp': {
                        'gte': cfg.start_time,
                        'lte': cfg.end_time
                    }}}
                ]
            }
        }
        print(f'[Elastic] Fetching from index: {cfg.index_pattern}')
        print(f'[Elastic] Time range: {cfg.start_time} → {cfg.end_time}')
        resp = self.es.search(
            index=cfg.index_pattern,
            body={'query': query, 'size': cfg.page_size, 'sort': [{'@timestamp': 'asc'}, {'_doc': 'asc'}]},
            scroll='3m'
        )
        scroll_id = resp['_scroll_id']
        hits      = resp['hits']['hits']
        total_available = resp['hits']['total']['value']
        print(f'[Elastic] Total matching documents: {total_available:,}')
        try:
            while hits:
                for hit in hits:
                    total_raw += 1
                    rec = normalize_elastic(hit['_source'])
                    if rec:
                        rec = self.resolver.resolve(rec)
                        records.append(rec)
                pct = min(100, total_raw / max(1, total_available) * 100)
                print(f'  Fetched {total_raw:,}/{total_available:,} ({pct:.1f}%) — {len(records):,} valid', end='\r')
                resp    = self.es.scroll(scroll_id=scroll_id, scroll='3m')
                scroll_id = resp['_scroll_id']
                hits    = resp['hits']['hits']
        finally:
            try:
                self.es.clear_scroll(scroll_id=scroll_id)
            except Exception:
                pass
        print(f'\n[Elastic] Done — {total_raw:,} raw fetched, {len(records):,} valid records')
        return records
