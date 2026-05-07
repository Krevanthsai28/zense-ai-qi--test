from typing import List,Dict,Optional
from dataclasses import dataclass,field
from collections import defaultdict
import sys,math
from wmt.models.trace_record import TraceRecord,SignalType


@dataclass
class JourneyDef:
    """User-defined journey for manual persona mode."""
    persona: str
    steps: List[str]
    think_time_ms: int = 3000

@dataclass
class PersonaJourney:
    name:          str
    cluster_id:    int
    session_count: int = 0
    traffic_share: float = 0.0
    dominant_path: List[str] = field(default_factory=list)
    entry_endpoint:str = ''
    exit_endpoint: str = ''
    avg_session_len:float = 0.0
    think_times:   Dict[str,Dict[str,float]] = field(default_factory=dict)
    transitions:   Dict[str,Dict[str,float]] = field(default_factory=dict)
    concurrency_vu:int = 0

@dataclass
class PersonaModel:
    personas:         List[PersonaJourney] = field(default_factory=list)
    total_sessions:   int = 0
    signal_used:      str = ''
    session_coverage: float = 0.0
    available:        bool = True
    unavailable_reason: str = ''

def _stitch_sessions(records: List[TraceRecord]) -> Dict[str,List[TraceRecord]]:
    sessions = defaultdict(list)
    for r in records:
        if r.resolved_session_id:
            sessions[r.resolved_session_id].append(r)
    for sid in sessions:
        sessions[sid].sort(key=lambda r: r.timestamp)
    return dict(sessions)

def _extract_path(session: List[TraceRecord]) -> List[str]:
    import re
    path = []
    for r in session:
        ep = re.sub(r'/\d{4,}','/{id}',r.endpoint)
        if not path or path[-1] != ep:
            path.append(ep)
    return path

def _think_times(session: List[TraceRecord]) -> List[float]:
    times = []
    for i in range(1,len(session)):
        gap = (session[i].timestamp - session[i-1].timestamp).total_seconds()*1000
        gap -= session[i-1].duration_ms
        if 0 < gap < 300000:
            times.append(gap)
    return times

def _vectorize(path: List[str], all_eps: List[str]) -> List[float]:
    ep_idx = {ep:i for i,ep in enumerate(all_eps)}
    vec = [0.0]*len(all_eps)
    for ep in path:
        if ep in ep_idx:
            vec[ep_idx[ep]] += 1
    total = sum(vec)
    if total > 0: vec = [v/total for v in vec]
    return vec

def _kmeans(vectors: List[List[float]], k: int, max_iter: int=100) -> List[int]:
    import random
    random.seed(42)
    n = len(vectors)
    if n <= k: return list(range(n))
    centroids = [vectors[i] for i in random.sample(range(n),k)]
    labels = [0]*n
    for _ in range(max_iter):
        new_labels = []
        for vec in vectors:
            dists = [sum((a-b)**2 for a,b in zip(vec,c)) for c in centroids]
            new_labels.append(dists.index(min(dists)))
        if new_labels == labels: break
        labels = new_labels
        for ki in range(k):
            cluster = [vectors[i] for i,l in enumerate(new_labels) if l==ki]
            if cluster:
                centroids[ki] = [sum(x)/len(cluster) for x in zip(*cluster)]
    return labels

def _elbow_k(vectors: List[List[float]], min_k: int, max_k: int) -> int:
    if len(vectors) < max_k: max_k = len(vectors)
    if min_k >= max_k: return min_k
    inertias = []
    for k in range(min_k, max_k+1):
        labels = _kmeans(vectors,k)
        centroids = {}
        for i,l in enumerate(labels):
            if l not in centroids: centroids[l]=[]
            centroids[l].append(vectors[i])
        centroid_means = {l:([sum(x)/len(v) for x in zip(*v)]) for l,v in centroids.items()}
        inertia = sum(sum((a-b)**2 for a,b in zip(vectors[i],centroid_means[labels[i]])) for i in range(len(vectors)))
        inertias.append(inertia)
    if len(inertias) < 3: return min_k
    diffs  = [inertias[i]-inertias[i+1] for i in range(len(inertias)-1)]
    diffs2 = [diffs[i]-diffs[i+1] for i in range(len(diffs)-1)]
    max_d2  = max(diffs2)
    avg_d2  = sum(abs(d) for d in diffs2) / len(diffs2)
    # only accept the elbow if the peak is at least 20% above the average noise level
    if max_d2 <= avg_d2 * 1.2:
        return min_k
    best_k = diffs2.index(max_d2) + min_k + 1
    return best_k

def _is_subsequence(steps: List[str], path: List[str]) -> bool:
    """Return True if every step in `steps` appears in `path` in order (non-contiguous match)."""
    it = iter(path)
    return all(step in it for step in steps)


class PersonaEngine:
    def __init__(self, min_k:int=2, max_k:int=8, min_session_len:int=2, bot_filter:bool=True):
        self.min_k=min_k; self.max_k=max_k
        self.min_session_len=min_session_len
        self.bot_filter=bot_filter

    def run(self, records: List[TraceRecord], mode: str = 'auto',
            journeys: Optional[List[JourneyDef]] = None) -> PersonaModel:
        """Dispatch to auto (K-means) or manual (journey matching) persona detection."""
        if mode == 'manual' and journeys:
            return self._run_manual(records, journeys)
        return self._run_auto(records)

    def _run_auto(self, records: List[TraceRecord]) -> PersonaModel:
        model = PersonaModel()
        if self.bot_filter:
            records = [r for r in records if not r.quality.is_bot]
        sessions = _stitch_sessions(records)
        sessions = {sid:sess for sid,sess in sessions.items() if len(sess)>=self.min_session_len}
        model.total_sessions = len(sessions)
        if model.total_sessions < self.min_k:
            model.available=False
            model.unavailable_reason=f'Only {model.total_sessions} sessions found (need {self.min_k})'
            return model
        total_recs = sum(len(s) for s in sessions.values())
        with_signal = sum(1 for r in records if r.resolved_session_id)
        model.session_coverage = round(with_signal/len(records)*100,1) if records else 0
        sig_counts = defaultdict(int)
        for r in records:
            sig_counts[r.signal_used.value] += 1
        model.signal_used = max(sig_counts, key=sig_counts.get) if sig_counts else 'none'
        sid_list  = sorted(sessions.keys())  # sort for deterministic vector ordering
        all_paths = [_extract_path(sessions[s]) for s in sid_list]
        all_eps   = sorted(set(ep for p in all_paths for ep in p))
        vectors   = [_vectorize(p,all_eps) for p in all_paths]
        print(f'[Persona] {model.total_sessions:,} sessions — running elbow method k={self.min_k}..{self.max_k}')
        best_k = _elbow_k(vectors, self.min_k, self.max_k)
        print(f'[Persona] Optimal k={best_k} — clustering...')
        labels = _kmeans(vectors, best_k)
        clusters: Dict[int,List[str]] = defaultdict(list)
        for sid,label in zip(sid_list,labels):
            clusters[label].append(sid)
        for cluster_id,sids in sorted(clusters.items(), key=lambda x:-len(x[1])):
            cluster_sessions = [sessions[s] for s in sids]
            all_paths_c = [_extract_path(s) for s in cluster_sessions]
            ep_freq: Dict[str,int] = defaultdict(int)
            for p in all_paths_c:
                for ep in p: ep_freq[ep] += 1
            dominant = sorted(ep_freq, key=ep_freq.get, reverse=True)[:6]
            trans: Dict[str,Dict[str,int]] = defaultdict(lambda:defaultdict(int))
            think: Dict[str,list] = defaultdict(list)
            for sess in cluster_sessions:
                for i in range(len(sess)-1):
                    a = sess[i].endpoint; b = sess[i+1].endpoint
                    trans[a][b] += 1
                    gap = (sess[i+1].timestamp-sess[i].timestamp).total_seconds()*1000
                    gap -= sess[i].duration_ms
                    if 0 < gap < 300000: think[a].append(gap)
            trans_prob = {}
            for a,targets in trans.items():
                total = sum(targets.values())
                trans_prob[a] = {b:round(c/total,3) for b,c in targets.items()}
            think_stats = {}
            for ep,times in think.items():
                if times:
                    think_stats[ep] = {'mean_ms':round(sum(times)/len(times),1),'std_ms':round((sum((t-sum(times)/len(times))**2 for t in times)/len(times))**0.5,1),'count':len(times)}
            all_durs = [r.duration_ms for s in cluster_sessions for r in s]
            obs_secs = max(1,(max(r.timestamp for s in cluster_sessions for r in s)-min(r.timestamp for s in cluster_sessions for r in s)).total_seconds())
            lam = len(all_durs)/obs_secs
            W   = (sum(all_durs)/len(all_durs)/1000) if all_durs else 1
            N   = max(1,round(lam*W))
            entries = [s[0].endpoint for s in cluster_sessions if s]
            exits   = [s[-1].endpoint for s in cluster_sessions if s]
            entry = max(set(entries),key=entries.count) if entries else ''
            exit_ = max(set(exits), key=exits.count)  if exits  else ''
            share = round(len(sids)/model.total_sessions*100,1)
            name  = f'persona_{cluster_id+1}'
            avg_len = round(sum(len(s) for s in cluster_sessions)/len(cluster_sessions),1)
            model.personas.append(PersonaJourney(
                name=name, cluster_id=cluster_id,
                session_count=len(sids), traffic_share=share,
                dominant_path=dominant, entry_endpoint=entry,
                exit_endpoint=exit_, avg_session_len=avg_len,
                think_times=think_stats, transitions=trans_prob,
                concurrency_vu=N
            ))
            print(f'  {name}: {len(sids):,} sessions ({share}%) — entry: {entry}')
        return model

    def _run_manual(self, records: List[TraceRecord], journeys: List[JourneyDef]) -> PersonaModel:
        """Match sessions against user-defined journey step sequences (subsequence match)."""
        model = PersonaModel()
        if self.bot_filter:
            records = [r for r in records if not r.quality.is_bot]
        sessions = _stitch_sessions(records)
        sessions = {sid: sess for sid, sess in sessions.items() if len(sess) >= self.min_session_len}
        model.total_sessions = len(sessions)

        with_signal = sum(1 for r in records if r.resolved_session_id)
        model.session_coverage = round(with_signal / len(records) * 100, 1) if records else 0
        sig_counts: Dict[str, int] = defaultdict(int)
        for r in records:
            sig_counts[r.signal_used.value] += 1
        model.signal_used = max(sig_counts, key=sig_counts.get) if sig_counts else 'none'

        if model.total_sessions == 0:
            model.available = False
            model.unavailable_reason = 'No valid sessions found'
            return model

        # Assign each session to the first matching journey (first-match, no double-counting).
        # bucket[i] → list of session lists matched to journeys[i]
        buckets: Dict[int, List[List[TraceRecord]]] = {i: [] for i in range(len(journeys))}
        unmatched: List[List[TraceRecord]] = []

        for sess in sessions.values():
            path = _extract_path(sess)
            matched = False
            for i, jdef in enumerate(journeys):
                if _is_subsequence(jdef.steps, path):
                    buckets[i].append(sess)
                    matched = True
                    break
            if not matched:
                unmatched.append(sess)

        # Build PersonaJourney for each defined journey.
        for i, jdef in enumerate(journeys):
            cluster_sessions = buckets[i]
            if not cluster_sessions:
                continue
            trans: Dict[str, Dict[str, int]] = defaultdict(lambda: defaultdict(int))
            think: Dict[str, list] = defaultdict(list)
            for sess in cluster_sessions:
                for j in range(len(sess) - 1):
                    a = sess[j].endpoint
                    b = sess[j + 1].endpoint
                    trans[a][b] += 1
                    gap = (sess[j + 1].timestamp - sess[j].timestamp).total_seconds() * 1000
                    gap -= sess[j].duration_ms
                    if 0 < gap < 300000:
                        think[a].append(gap)
            trans_prob = {}
            for a, targets in trans.items():
                total = sum(targets.values())
                trans_prob[a] = {b: round(c / total, 3) for b, c in targets.items()}
            think_stats = {}
            for ep, times in think.items():
                if times:
                    mean = sum(times) / len(times)
                    std = (sum((t - mean) ** 2 for t in times) / len(times)) ** 0.5
                    think_stats[ep] = {'mean_ms': round(mean, 1), 'std_ms': round(std, 1), 'count': len(times)}
            all_durs = [r.duration_ms for s in cluster_sessions for r in s]
            obs_secs = max(1, (
                max(r.timestamp for s in cluster_sessions for r in s) -
                min(r.timestamp for s in cluster_sessions for r in s)
            ).total_seconds())
            lam = len(all_durs) / obs_secs
            W = (sum(all_durs) / len(all_durs) / 1000) if all_durs else 1
            N = max(1, round(lam * W))
            entries = [s[0].endpoint for s in cluster_sessions if s]
            exits = [s[-1].endpoint for s in cluster_sessions if s]
            entry = max(set(entries), key=entries.count) if entries else (jdef.steps[0] if jdef.steps else '')
            exit_ = max(set(exits), key=exits.count) if exits else (jdef.steps[-1] if jdef.steps else '')
            share = round(len(cluster_sessions) / model.total_sessions * 100, 1)
            avg_len = round(sum(len(s) for s in cluster_sessions) / len(cluster_sessions), 1)
            model.personas.append(PersonaJourney(
                name=jdef.persona, cluster_id=i,
                session_count=len(cluster_sessions), traffic_share=share,
                dominant_path=jdef.steps[:6], entry_endpoint=entry,
                exit_endpoint=exit_, avg_session_len=avg_len,
                think_times=think_stats, transitions=trans_prob,
                concurrency_vu=N,
            ))
            print(f'  [manual] {jdef.persona}: {len(cluster_sessions):,} sessions ({share}%)')

        # Uncategorised bucket.
        if unmatched:
            all_durs = [r.duration_ms for s in unmatched for r in s]
            obs_secs = max(1, (
                max(r.timestamp for s in unmatched for r in s) -
                min(r.timestamp for s in unmatched for r in s)
            ).total_seconds())
            lam = len(all_durs) / obs_secs
            W = (sum(all_durs) / len(all_durs) / 1000) if all_durs else 1
            N = max(1, round(lam * W))
            ep_freq: Dict[str, int] = defaultdict(int)
            for s in unmatched:
                for ep in _extract_path(s):
                    ep_freq[ep] += 1
            dominant = sorted(ep_freq, key=ep_freq.get, reverse=True)[:6]
            entries_u = [s[0].endpoint for s in unmatched if s]
            exits_u = [s[-1].endpoint for s in unmatched if s]
            entry_u = max(set(entries_u), key=entries_u.count) if entries_u else ''
            exit_u = max(set(exits_u), key=exits_u.count) if exits_u else ''
            share_u = round(len(unmatched) / model.total_sessions * 100, 1)
            avg_len_u = round(sum(len(s) for s in unmatched) / len(unmatched), 1)
            model.personas.append(PersonaJourney(
                name='Uncategorised', cluster_id=len(journeys),
                session_count=len(unmatched), traffic_share=share_u,
                dominant_path=dominant, entry_endpoint=entry_u,
                exit_endpoint=exit_u, avg_session_len=avg_len_u,
                think_times={}, transitions={},
                concurrency_vu=N,
            ))
            print(f'  [manual] Uncategorised: {len(unmatched):,} sessions ({share_u}%)')

        return model
