"""Python mirror of the shared TypeScript finance engine.

Both implementations interpret the same ``shared/categories.json`` ruleset and
``backend/tests/test_golden.py`` asserts the Python output byte-for-byte against
``shared/fixtures/golden.json`` produced by the TypeScript engine.
"""
from .text import (  # noqa: F401
    clean_for_merchant,
    fingerprint,
    hash64,
    normalize_description,
    normalize_text,
    title_case,
)
from .categories import (  # noqa: F401
    CategorizationResult,
    categorize,
    learn_merchant_rules,
    load_ruleset,
    resolve_merchant,
)
from .parse import (  # noqa: F401
    find_amount_in_line,
    parse_amount,
    parse_csv,
    parse_csv_statement,
    parse_date,
    parse_pdf_text,
    parse_rows,
    parse_statement,
)
from .pipeline import (  # noqa: F401
    apply_category_change,
    import_statement,
    process_transactions,
    recategorise,
)
from .analytics import (  # noqa: F401
    build_analytics,
    category_breakdown,
    daily_series,
    merchant_analysis,
    monthly_totals,
    summarize,
)
from .filters import (  # noqa: F401
    filter_facets,
    filter_transactions,
    matches_filter,
    sort_transactions,
)
from .statements import (  # noqa: F401
    analyze_selection,
    compare_selections,
    compute_statement_stats,
    dedupe_selection,
    is_refund,
    summarise_selection,
)
from .recurring import detect_recurring, recurring_monthly_commitment  # noqa: F401
from .budgets import budget_status, suggest_budgets  # noqa: F401
