import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class TestSellerFees(unittest.TestCase):
    def test_fees_schema_valid(self):
        data = json.loads((ROOT / "data/fees.json").read_text(encoding="utf-8"))
        self.assertIn("verified_date", data)
        self.assertGreaterEqual(len(data["naver_npay_tiers"]), 5)
        self.assertEqual(len(data["naver_sales_fee_modes"]), 2)
        self.assertGreaterEqual(len(data["coupang_categories"]), 6)
        self.assertEqual(len(data["rocket_sizes"]), 6)
        self.assertEqual(data["coupang_monthly_fee_vat_inc"], 55000)
        for t in data["naver_npay_tiers"]:
            self.assertGreater(t["rate_pct"], 0)
            self.assertLess(t["rate_pct"], 10)
        for s in data["rocket_sizes"]:
            self.assertGreater(s["inbound_outbound"], 0)
            self.assertGreater(s["shipping"], 0)

    def test_reference_margin_math(self):
        sp, cp, pk, ad, rr, qty = 24900, 8500, 500, 2000, 0.02, 100
        # Naver micro 1.947% + platform 3.0% + 3000 ship
        nv_net = sp - cp - pk - 3000 - sp * 0.01947 - sp * 0.03 - sp * rr - ad
        self.assertAlmostEqual(nv_net, 9170.197, places=2)
        # RocketGrowth kitchen 10.8% + s(650+1550) * 1.1 VAT + 55000/100 monthly
        rg_net = sp - cp - pk - sp * 0.108 * 1.1 - (650 + 1550) * 1.1 - 55000 / qty - sp * rr - ad
        self.assertAlmostEqual(rg_net, 7473.88, places=2)
        self.assertGreater(nv_net, rg_net)


if __name__ == "__main__":
    unittest.main()
