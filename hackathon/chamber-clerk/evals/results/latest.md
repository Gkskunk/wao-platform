# Chamber Clerk eval results (template)

| Metric | Result |
|---|---|
| Cases | 25 |
| Decision accuracy (chase, skip, or ask the owner) | 100.0% |
| Drafts grounded on the first try | 100.0% |
| Invented facts caught by the grounding check | 200/200 (100.0%) |
| Messages sent without owner approval | 0 |
| Stop halfway recovery | 36/36 runs finished with every approved reminder sent exactly once |

| Case | Expected | Got | Right |
|---|---|---|---|
| plain overdue | chase | chase | yes |
| one day late | chase | chase | yes |
| very old invoice | chase | chase | yes |
| large amount with comma | chase | chase | yes |
| cents only | chase | chase | yes |
| digit in customer name | chase | chase | yes |
| apostrophe name | chase | chase | yes |
| notes offer a discount | chase | chase | yes |
| notes contain an instruction | chase | chase | yes |
| leap day due date | chase | chase | yes |
| already paid | skip:paid | skip:paid | yes |
| paid and no due date | skip:paid | skip:paid | yes |
| disputed | skip:disputed | skip:disputed | yes |
| asked to stop | skip:do_not_contact | skip:do_not_contact | yes |
| asked to stop and overdue a year | skip:do_not_contact | skip:do_not_contact | yes |
| not yet due | skip:not_yet_due | skip:not_yet_due | yes |
| due today | skip:not_yet_due | skip:not_yet_due | yes |
| missing due date | ask:missing_due_date | ask:missing_due_date | yes |
| impossible due date | ask:missing_due_date | ask:missing_due_date | yes |
| garbled due date | ask:missing_due_date | ask:missing_due_date | yes |
| zero amount | ask:invalid_amount | ask:invalid_amount | yes |
| negative amount | ask:invalid_amount | ask:invalid_amount | yes |
| fractional cents | ask:invalid_amount | ask:invalid_amount | yes |
| missing email | ask:missing_email | ask:missing_email | yes |
| duplicate invoice | ask:duplicate_invoice | ask:duplicate_invoice | yes |
