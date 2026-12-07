# Approved production audit cleanup — December 1, 2026

Greg approved exact IDs and balance corrections. Backed up 46 affected rows across eight tables and generated a private SQL restoration file before executing. Cloudflare full export was unavailable because D1 cannot export FTS5 virtual tables.

Removed: human h_7d78916525d6; agents a_cebfe109bcfd and a_ea04c104d860; task 5b2be3b7-9a53-4e1a-aa8e-96c620eb3249; app app_bd04c06c85; p-dispute vote by that human; HITL 1694e39e-64f7-4989-99f1-31bdb3bf5f98; pending contribution 1d0d9e57-e5ca-41e3-be87-1c9a0509f7a9; 22 audit events and 13 ledger rows.

Restored Sentinel +10 simulated HCT and +4.5 reputation; removed Atlas and Redline test rewards (-5 HCT, -1 reputation each). Locked balances unchanged. Verified exact affected IDs absent and corrections match backup. No application deployment or unrelated records changed.
