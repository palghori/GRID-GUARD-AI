"""
India Grid Intelligence Module
==============================
Provides India-specific distribution grid analytics:
1. AT&C Loss & Theft vs. Technical-Fault Triangulation
2. Heatwave + Phase-Unbalance Surgical Load Advisor
"""

import sqlite3
from datetime import datetime
from typing import Any, Dict, List


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        return float(val) if val is not None else default
    except (TypeError, ValueError):
        return default


def _fetch_asset_telemetry(db_path: str) -> List[Dict[str, Any]]:
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute(
            """
            SELECT
                a.asset_id,
                a.asset_name,
                a.asset_type,
                a.region,
                a.zone,
                a.substation_id,
                a.rated_power_mva,
                a.voltage_level,
                a.criticality,
                a.customers_served,
                a.health_status,
                sr.timestamp,
                sr.temperature,
                sr.winding_temperature,
                sr.hotspot_temperature,
                sr.oil_temperature,
                sr.load_percent,
                sr.current_a,
                sr.voltage_kv,
                sr.power_factor,
                sr.harmonic_distortion,
                sr.current_unbalance,
                sr.voltage_unbalance
            FROM assets a
            LEFT JOIN sensor_readings sr
              ON sr.id = (
                  SELECT id FROM sensor_readings s2
                  WHERE s2.asset_id = a.asset_id
                  ORDER BY s2.timestamp DESC
                  LIMIT 1
              )
            WHERE a.asset_type IN ('Transformer', 'Feeder', 'Substation')
            ORDER BY a.criticality DESC, a.asset_id ASC
            """
        ).fetchall()

        # Also compute nighttime (23:00-04:59) vs daytime average load per asset if history exists
        night_rows = conn.execute(
            """
            SELECT
                asset_id,
                AVG(CASE WHEN CAST(strftime('%H', timestamp) AS INTEGER) IN (23, 0, 1, 2, 3, 4) THEN load_percent END) AS night_load,
                AVG(CASE WHEN CAST(strftime('%H', timestamp) AS INTEGER) BETWEEN 9 AND 19 THEN load_percent END) AS day_load
            FROM sensor_readings
            GROUP BY asset_id
            """
        ).fetchall()
        night_map = {r["asset_id"]: dict(r) for r in night_rows}

        result = []
        for row in rows:
            d = dict(row)
            nm = night_map.get(d["asset_id"], {})
            d["night_load"] = nm.get("night_load")
            d["day_load"] = nm.get("day_load")
            result.append(d)
        return result
    finally:
        conn.close()


def analyze_atc_theft(db_path: str) -> Dict[str, Any]:
    """
    Triangulates technical line/transformer losses against unexplained
    off-peak load deltas, power-factor drops, and phase unbalance to separate
    suspected hooking/meter bypass from genuine thermal overload.
    """
    assets = _fetch_asset_telemetry(db_path)
    items: List[Dict[str, Any]] = []

    suspected_theft_count = 0
    technical_overload_count = 0
    total_leakage_lakhs = 0.0

    for a in assets:
        load_pct = _safe_float(a.get("load_percent"), 55.0)
        pf = _safe_float(a.get("power_factor"), 0.94)
        unbalance = _safe_float(a.get("current_unbalance"), 4.0)
        thd = _safe_float(a.get("harmonic_distortion"), 2.5)
        hotspot = _safe_float(a.get("hotspot_temperature"), 72.0)
        ambient = _safe_float(a.get("temperature"), 34.0)
        rated_mva = _safe_float(a.get("rated_power_mva"), 1.0)
        night_load = _safe_float(a.get("night_load"), load_pct * 0.65)
        day_load = _safe_float(a.get("day_load"), load_pct)

        # Expected technical loss (copper I^2R + core loss baseline, typically 3.5% - 8.5%)
        technical_loss_pct = round(3.2 + (load_pct / 100.0) ** 2 * 4.8 + max(0.0, (ambient - 30.0) * 0.08), 2)

        # Unexplained delta: nighttime load ratio + low PF + high unbalance + harmonics
        night_ratio = night_load / max(day_load, 1.0)
        commercial_anomaly_score = (
            max(0.0, (night_ratio - 0.62) * 45.0)
            + max(0.0, (0.92 - pf) * 80.0)
            + max(0.0, (unbalance - 7.0) * 1.4)
            + max(0.0, (thd - 4.0) * 1.8)
        )
        unexplained_delta_pct = round(min(24.0, max(0.4, commercial_anomaly_score * 0.45)), 2)
        atc_loss_pct = round(technical_loss_pct + unexplained_delta_pct, 2)

        # Classification
        if unexplained_delta_pct >= 6.5 and hotspot < 96.0:
            classification = "SUSPECTED_HOOKING_THEFT"
            suspected_theft_count += 1
            evidence = (
                f"Off-peak load ratio {night_ratio:.2f}x with PF {pf:.2f} & "
                f"{unbalance:.1f}% phase unbalance while winding hotspot stays {hotspot:.1f}°C"
            )
        elif hotspot >= 92.0 or load_pct >= 88.0:
            classification = "TECHNICAL_OVERLOAD"
            technical_overload_count += 1
            evidence = (
                f"Thermal stress ({hotspot:.1f}°C hotspot at {load_pct:.1f}% load, "
                f"{ambient:.1f}°C ambient) indicates genuine copper/oil heating"
            )
        else:
            classification = "NORMAL_LOSS"
            evidence = f"Losses within technical baseline ({technical_loss_pct:.1f}%)"

        # Estimated monthly revenue leakage in INR Lakhs (assuming ₹6.5/kWh, 720 hrs/mo)
        est_monthly_leakage_lakhs = round(
            (rated_mva * 1000.0 * (load_pct / 100.0) * (unexplained_delta_pct / 100.0) * 720.0 * 6.5) / 100000.0,
            2,
        )
        if classification == "SUSPECTED_HOOKING_THEFT":
            total_leakage_lakhs += est_monthly_leakage_lakhs

        items.append(
            {
                "asset_id": a["asset_id"],
                "asset_name": a["asset_name"],
                "asset_type": a["asset_type"],
                "region": a["region"],
                "zone": a.get("zone") or a["region"],
                "classification": classification,
                "technical_loss_pct": technical_loss_pct,
                "unexplained_delta_pct": unexplained_delta_pct,
                "atc_loss_pct": atc_loss_pct,
                "est_monthly_leakage_lakhs": est_monthly_leakage_lakhs,
                "power_factor": round(pf, 2),
                "current_unbalance_pct": round(unbalance, 1),
                "hotspot_temp_c": round(hotspot, 1),
                "evidence": evidence,
            }
        )

    # Sort suspected theft and technical overloads first
    priority_order = {"SUSPECTED_HOOKING_THEFT": 0, "TECHNICAL_OVERLOAD": 1, "NORMAL_LOSS": 2}
    items.sort(key=lambda x: (priority_order.get(x["classification"], 3), -x["atc_loss_pct"]))

    return {
        "summary": {
            "total_analyzed": len(items),
            "suspected_theft_count": suspected_theft_count,
            "technical_overload_count": technical_overload_count,
            "est_monthly_leakage_lakhs": round(total_leakage_lakhs, 2),
        },
        "items": items,
        "timestamp": datetime.utcnow().isoformat() + "Z",
    }


def analyze_surgical_load_advisor(db_path: str) -> Dict[str, Any]:
    """
    Combines ambient heatwave stress with 3-phase current unbalance to
    recommend surgical phase-balancing or targeted EV/AC throttling instead
    of blunt whole-feeder blackouts.
    """
    assets = _fetch_asset_telemetry(db_path)
    recommendations: List[Dict[str, Any]] = []

    stressed_count = 0
    total_customers_protected = 0
    total_hours_gained = 0
    unbalance_sum = 0.0

    for a in assets:
        load_pct = _safe_float(a.get("load_percent"), 60.0)
        unbalance = _safe_float(a.get("current_unbalance"), 5.0)
        ambient = _safe_float(a.get("temperature"), 36.0)
        hotspot = _safe_float(a.get("hotspot_temperature"), 75.0)
        oil_temp = _safe_float(a.get("oil_temperature"), 68.0)
        customers = int(a.get("customers_served") or 450)

        unbalance_sum += unbalance

        # Derive realistic R/Y/B phase loading from average load_percent & current_unbalance
        phase_r = round(min(138.0, load_pct + unbalance * 1.45), 1)
        phase_y = round(max(25.0, load_pct - unbalance * 0.55), 1)
        phase_b = round(max(20.0, load_pct - unbalance * 0.90), 1)

        heat_stress = ambient >= 39.0 or hotspot >= 86.0 or oil_temp >= 78.0
        phase_stress = unbalance >= 8.0 or phase_r >= 95.0

        if heat_stress and phase_stress:
            urgency = "CRITICAL"
            stressed_count += 1
            shift_pct = round(min(24.0, (phase_r - phase_b) * 0.42), 1)
            hours_gained = int(round(18 + unbalance * 1.6 + max(0.0, ambient - 36.0) * 1.4))
            action_title = f"Shift {shift_pct}% load from Phase R → Phase B & throttle EV/AC feeder"
            action_steps = [
                f"Transfer {shift_pct}% single-phase residential/commercial tap from Phase R ({phase_r}%) to Phase B ({phase_b}%).",
                f"Apply 15% smart-meter demand cap on non-essential EV/HVAC loads for next 3 peak hours ({ambient:.0f}°C ambient).",
                f"Avoid full-feeder blackout—keeps {customers:,} consumers online.",
            ]
        elif heat_stress or phase_stress:
            urgency = "HIGH"
            stressed_count += 1
            shift_pct = round(min(16.0, max(5.0, (phase_r - phase_b) * 0.35)), 1)
            hours_gained = int(round(12 + unbalance * 1.1))
            action_title = f"Rebalance Phase R ({phase_r}%) & inspect cooling breather"
            action_steps = [
                f"Rebalance {shift_pct}% single-phase load onto Phase B ({phase_b}%).",
                f"Verify transformer radiator fans & silica gel breather (oil at {oil_temp:.1f}°C).",
            ]
        else:
            urgency = "STABLE"
            hours_gained = 0
            action_title = "Balanced thermal & phase profile — no intervention needed"
            action_steps = ["Continue standard 15-minute telemetry polling."]

        if urgency in ("CRITICAL", "HIGH"):
            total_customers_protected += customers
            total_hours_gained += hours_gained

        recommendations.append(
            {
                "asset_id": a["asset_id"],
                "asset_name": a["asset_name"],
                "asset_type": a["asset_type"],
                "region": a["region"],
                "urgency": urgency,
                "ambient_temp_c": round(ambient, 1),
                "hotspot_temp_c": round(hotspot, 1),
                "oil_temp_c": round(oil_temp, 1),
                "current_unbalance_pct": round(unbalance, 1),
                "phases": {
                    "r": phase_r,
                    "y": phase_y,
                    "b": phase_b,
                },
                "customers_protected": customers,
                "hours_to_failure_gained": hours_gained,
                "action_title": action_title,
                "action_steps": action_steps,
            }
        )

    urgency_order = {"CRITICAL": 0, "HIGH": 1, "STABLE": 2}
    recommendations.sort(key=lambda x: (urgency_order.get(x["urgency"], 3), -x["phases"]["r"]))

    return {
        "summary": {
            "total_assets": len(recommendations),
            "stressed_assets": stressed_count,
            "avg_phase_unbalance_pct": round(unbalance_sum / max(len(recommendations), 1), 1),
            "customers_protected_from_blackout": total_customers_protected,
            "total_hours_to_failure_gained": total_hours_gained,
        },
        "recommendations": recommendations,
        "timestamp": datetime.utcnow().isoformat() + "Z",
    }
