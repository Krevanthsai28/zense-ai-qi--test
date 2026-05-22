import json,sys
from datetime import datetime
from pathlib import Path
sys.path.insert(0,r'C:\Users\loges\OneDrive\Desktop\Infra')
from wmt.analysis.transaction_engine import TransactionModel
from wmt.analysis.persona_engine import PersonaModel

def render_html(tx:TransactionModel, pm:PersonaModel, src:dict, out_dir:str) -> str:
    Path(out_dir).mkdir(parents=True,exist_ok=True)
    ts=datetime.now().strftime('%Y%m%d_%H%M%S')
    out=Path(out_dir)/f'wmt_report_{ts}.html'
    ep_rows=''.join([
        f'<tr><td>{e.endpoint}</td><td>{e.count:,}</td>'
        f'<td>{e.tps_mean:.4f}</td><td>{e.tps_peak:.4f}</td>'
        f'<td>{e.p50_ms:.0f}</td><td>{e.p90_ms:.0f}</td><td>{e.p99_ms:.0f}</td>'
        f'<td class="{"err" if e.error_rate>5 else ""}">{e.error_rate:.1f}%</td></tr>'
        for e in tx.endpoints])
    daily_rows=''.join([
        f'<tr><td>{d.date}</td><td>{d.count:,}</td>'
        f'<td>{d.tps_mean:.4f}</td><td>{d.tps_peak:.4f}</td></tr>'
        for d in tx.daily_stats])
    hlabels=json.dumps([f'{h:02d}:00' for h in sorted(tx.hourly_tps.keys())])
    hvalues=json.dumps([round(tx.hourly_tps[h],4) for h in sorted(tx.hourly_tps.keys())])
    dlabels=json.dumps([d.date for d in tx.daily_stats])
    dvalues=json.dumps([d.count for d in tx.daily_stats])
    p_rows=''; p_cards=''
    if pm.available:
        for p in pm.personas:
            path_str=' → '.join(p.dominant_path[:5])
            p_rows+=(
                f'<tr><td>{p.name}</td><td>{p.session_count:,}</td>'
                f'<td>{p.traffic_share:.1f}%</td><td>{p.concurrency_vu}</td>'
                f'<td>{p.avg_session_len:.1f}</td>'
                f'<td class="path">{path_str}</td></tr>')
            think_rows=''.join(
                f'<tr><td>{ep}</td><td>{v["mean_ms"]:.0f} ms</td><td>{v["std_ms"]:.0f} ms</td></tr>'
                for ep,v in list(p.think_times.items())[:8])
            p_cards+=f'''
            <div class="card">
              <h3>{p.name} <span class="badge">{p.traffic_share:.1f}% traffic</span></h3>
              <div class="meta">Sessions: {p.session_count:,} &nbsp;|&nbsp; Avg steps: {p.avg_session_len:.1f} &nbsp;|&nbsp; Est. VUs: {p.concurrency_vu}</div>
              <div class="meta">Entry: <code>{p.entry_endpoint}</code> &nbsp;→&nbsp; Exit: <code>{p.exit_endpoint}</code></div>
              <p><strong>Dominant path:</strong><br><span class="path">{" → ".join(p.dominant_path[:6])}</span></p>
              <table><tr><th>Endpoint</th><th>Mean think time</th><th>Std dev</th></tr>{think_rows}</table>
            </div>'''
    total_vu=sum(p.concurrency_vu for p in pm.personas)
    html=f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<title>WMT Workload Model Report</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js"></script>
<style>
*{{box-sizing:border-box;margin:0;padding:0}}
body{{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f5f7fa;color:#1a1a2e;font-size:14px}}
header{{background:linear-gradient(135deg,#1a1a2e,#16213e);color:#fff;padding:28px 40px}}
header h1{{font-size:26px;font-weight:700;letter-spacing:-.3px}}
header p{{opacity:.7;margin-top:6px;font-size:13px}}
.container{{max-width:1280px;margin:0 auto;padding:28px 40px}}
.grid4{{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin:24px 0}}
.grid2{{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:20px 0}}
.stat{{background:#fff;border-radius:12px;padding:22px;box-shadow:0 1px 4px rgba(0,0,0,.08)}}
.stat .val{{font-size:32px;font-weight:700;color:#2d6cdf}}
.stat .sub{{font-size:11px;color:#888;margin-top:2px}}
.stat .lbl{{font-size:12px;color:#555;margin-top:6px}}
.section{{background:#fff;border-radius:12px;padding:24px;margin:20px 0;box-shadow:0 1px 4px rgba(0,0,0,.08)}}
.section h2{{font-size:15px;font-weight:600;margin-bottom:14px;padding-bottom:10px;border-bottom:2px solid #e8ecf4;display:flex;align-items:center;gap:10px}}
table{{width:100%;border-collapse:collapse;font-size:13px}}
th{{background:#f4f6fb;padding:10px 14px;text-align:left;font-weight:600;color:#444;font-size:12px;text-transform:uppercase;letter-spacing:.4px}}
td{{padding:10px 14px;border-bottom:1px solid #f0f2f8}}
tr:last-child td{{border-bottom:none}}
tr:hover td{{background:#fafbff}}
.err{{color:#e53e3e;font-weight:700}}
.ok{{color:#2e7d32}}
.path{{font-family:'Courier New',monospace;font-size:12px;color:#2d6cdf;line-height:1.6}}
.badge{{background:#e0eaff;color:#2d6cdf;padding:3px 10px;border-radius:20px;font-size:11px;font-weight:600}}
.badge-green{{background:#e6f4ea;color:#2e7d32;padding:3px 10px;border-radius:20px;font-size:11px;font-weight:600}}
.badge-amber{{background:#fff8e1;color:#f57f17;padding:3px 10px;border-radius:20px;font-size:11px;font-weight:600}}
.card{{border:1px solid #e8ecf4;border-radius:10px;padding:18px;margin:12px 0;background:#fafbff}}
.card h3{{font-size:14px;font-weight:600;margin-bottom:10px;display:flex;align-items:center;gap:8px}}
.meta{{font-size:12px;color:#666;margin:5px 0;line-height:1.5}}
code{{background:#e8f0fe;color:#1a56db;padding:2px 6px;border-radius:4px;font-size:11px}}
.chart-wrap{{position:relative;height:260px;margin-top:14px}}
.shape-badge{{padding:4px 14px;border-radius:20px;font-size:12px;font-weight:700;display:inline-block}}
.shape-DIURNAL{{background:#e6f4ea;color:#2e7d32}}
.shape-FLAT{{background:#e8f0fe;color:#1a56db}}
.shape-SPIKE{{background:#fce8e6;color:#c62828}}
.shape-RAMP{{background:#fff8e1;color:#f57f17}}
.shape-UNKNOWN{{background:#f5f5f5;color:#666}}
.highlight{{background:#fffde7;border-left:3px solid #fbc02d;padding:10px 14px;margin:10px 0;border-radius:0 6px 6px 0;font-size:12px}}
</style></head><body>
<header>
  <h1>WMT — Workload Model Report</h1>
  <p>Generated {datetime.now().strftime("%Y-%m-%d %H:%M:%S")} &nbsp;·&nbsp; Source: {src.get("source","unknown")} &nbsp;·&nbsp; Records analysed: {tx.total_records:,} &nbsp;·&nbsp; Observation: {tx.observation_days} days</p>
</header>
<div class="container">

  <div class="grid4">
    <div class="stat"><div class="val">{tx.total_records:,}</div><div class="lbl">Total transactions</div></div>
    <div class="stat"><div class="val">{tx.peak_day_tps_mean:.2f}</div><div class="sub">peak day avg</div><div class="lbl">TPS (mean)</div></div>
    <div class="stat"><div class="val">{tx.peak_day_tps_peak:.2f}</div><div class="sub">peak hour of peak day</div><div class="lbl">TPS (peak)</div></div>
    <div class="stat"><div class="val">{tx.recommended_vu}</div><div class="sub">Little's Law · peak hour</div><div class="lbl">Recommended VUs</div></div>
  </div>

  <div class="grid2">
    <div class="section">
      <h2>Hourly TPS profile &nbsp;<span class="shape-badge shape-{tx.load_shape}">{tx.load_shape}</span></h2>
      <div class="meta">Peak hour: <strong>{tx.peak_hour:02d}:00</strong> &nbsp;·&nbsp; Idle hour: <strong>{tx.idle_hour:02d}:00</strong> &nbsp;·&nbsp; Bots filtered: <strong>{tx.bot_records:,}</strong> &nbsp;·&nbsp; Error txns: <strong>{tx.error_records:,}</strong></div>
      <div class="chart-wrap"><canvas id="tpsChart"></canvas></div>
    </div>
    <div class="section">
      <h2>Daily transaction volume (15 days)</h2>
      <div class="meta">Peak day: <strong>{max(tx.daily_stats,key=lambda d:d.count).date if tx.daily_stats else "N/A"}</strong> with <strong>{tx.peak_day_count:,}</strong> transactions</div>
      <div class="chart-wrap"><canvas id="dailyChart"></canvas></div>
    </div>
  </div>

  <div class="section">
    <h2>Daily breakdown</h2>
    <table><tr><th>Date</th><th>Transactions</th><th>TPS mean</th><th>TPS peak hour</th></tr>{daily_rows}</table>
  </div>

  <div class="section">
    <h2>Transaction model — all endpoints</h2>
    <div class="highlight">TPS values based on peak day ({max(tx.daily_stats,key=lambda d:d.count).date if tx.daily_stats else "N/A"}). Latency percentiles across full observation window.</div>
    <table><tr><th>Endpoint</th><th>Total hits</th><th>TPS mean</th><th>TPS peak</th><th>p50 ms</th><th>p90 ms</th><th>p99 ms</th><th>Error %</th></tr>
    {ep_rows}</table>
  </div>

  <div class="section">
    <h2>Persona model &nbsp;<span class="badge">{pm.total_sessions:,} sessions</span> &nbsp;<span class="badge-green">Signal: {pm.signal_used}</span> &nbsp;<span class="badge-amber">Coverage: {pm.session_coverage:.1f}%</span></h2>
    {"<table><tr><th>Persona</th><th>Sessions</th><th>Traffic %</th><th>Est. VUs</th><th>Avg steps</th><th>Dominant journey</th></tr>" + p_rows + "</table>" if pm.available else "<p class=err>" + pm.unavailable_reason + "</p>"}
  </div>

  {"<div class=section><h2>Persona detail — think times &amp; journeys</h2>" + p_cards + "</div>" if pm.available else ""}

</div>
<script>
new Chart(document.getElementById('tpsChart'),{{type:'bar',data:{{labels:{hlabels},datasets:[{{label:'Avg TPS',data:{hvalues},backgroundColor:'rgba(45,108,223,0.7)',borderRadius:4}}]}},options:{{responsive:true,maintainAspectRatio:false,plugins:{{legend:{{display:false}}}},scales:{{y:{{title:{{display:true,text:'TPS'}}}}}}}}}})
new Chart(document.getElementById('dailyChart'),{{type:'bar',data:{{labels:{dlabels},datasets:[{{label:'Transactions',data:{dvalues},backgroundColor:'rgba(46,125,50,0.7)',borderRadius:4}}]}},options:{{responsive:true,maintainAspectRatio:false,plugins:{{legend:{{display:false}}}},scales:{{y:{{title:{{display:true,text:'Transactions'}}}}}}}}}})
</script>
</body></html>'''
    with open(out,'w',encoding='utf-8') as f:
        f.write(html)
    print(f'[Report] Written: {out}')
    return str(out)
