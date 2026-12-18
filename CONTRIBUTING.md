# Contributing

Thanks for helping. Mathematicians, Lean users and developers are all welcome.

## Ground rules

- **No AI judgements in the product.** Checks must be deterministic; anything about meaning
  becomes a human review task.
- **Schemas first.** A change to a file format starts with the JSON Schema in `schema/`, then the
  copy in `cli/src/pwb/schemas/` (a test keeps them identical), then the code.
- **Ledger rules are strict on purpose.** Any change to how entries are hashed or checked needs
  a new schema version, because existing ledgers must keep verifying.
- **Ranking weights are public.** Changing a weight means a new `RULES_VERSION` in
  `cli/src/pwb/ranking.py`.

## Development

```sh
python -m pip install -e "cli[dev]"
cd cli && python -m pytest
```

Be respectful and assume good faith. Report conduct problems to the maintainers privately.
