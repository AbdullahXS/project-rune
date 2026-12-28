"""Reads DXF files with ezdxf (MIT, development only) and reports what an independent reader finds.

    python -I check-dxf.py drawing.dxf ...

Ends with an error when ezdxf has to repair anything.
"""
import json
import sys
from collections import Counter

import ezdxf
from ezdxf.math import bulge_to_arc


def look(path):
    doc = ezdxf.readfile(path)
    audit = doc.audit()
    space = doc.modelspace()
    out = {
        "file": path,
        "version": doc.dxfversion,
        "unit": doc.header.get("$INSUNITS"),
        "errors": [e.message for e in audit.errors],
        "repaired": [e.message for e in audit.fixes],
        "entities": dict(Counter(e.dxftype() for e in space)),
        "layers": {
            l.dxf.name: [l.dxf.color, l.dxf.linetype, l.dxf.lineweight, l.rgb] for l in doc.layers
        },
        "dimensions": [
            {
                "type": d.dimtype,
                "measured": round(d.get_measurement(), 9)
                if isinstance(d.get_measurement(), (int, float))
                else str(d.get_measurement()),
                "text": d.dxf.text,
                "block": len(d.get_geometry_block() or []),
            }
            for d in space.query("DIMENSION")
        ],
        "hatches": [
            {
                "pattern": h.dxf.pattern_name,
                "paths": len(h.paths),
                "lines": len(h.pattern.lines) if h.pattern else 0,
            }
            for h in space.query("HATCH")
        ],
        "circles": [[*c.dxf.center.xy, c.dxf.radius] for c in space.query("CIRCLE")][:20],
        "arcs": [
            [round(v, 9) for v in (*bulge_to_arc((x, y), (x2, y2), b)[0], bulge_to_arc((x, y), (x2, y2), b)[3])]
            for p in space.query("LWPOLYLINE")
            for (x, y, b), (x2, y2, _) in zip(p.get_points("xyb"), p.get_points("xyb")[1:])
            if b
        ][:20],
    }
    return out


results = [look(p) for p in sys.argv[1:]]
print(json.dumps(results, indent=1, ensure_ascii=False, default=str))
sys.exit(any(r["errors"] or r["repaired"] for r in results))
