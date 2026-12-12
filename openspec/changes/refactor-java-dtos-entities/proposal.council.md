# Council Notes: proposal

## Author Summary
The draft separated generated and handwritten transfer types from persisted state, introduced explicit mapping, and scoped Bean Validation to request constraints.

## Reviewer Challenges
- Correct the exact package names and preserve the distinction between generated and handwritten types.
- Protect upstream F1 checks and existing error precedence as well as database checks.
- Verify inactive controller records have no framework bindings before removal.

## Resolutions
- Accepted: Use `generated.api`, `dto`, and `entities` as agreed, with persistence types only in the betting backend.
- Accepted: Preserve error precedence and both stateful validation boundaries. Document the concrete package checks in the spec.
- Accepted: Map partial requests to service inputs rather than deriving missing server-owned state.

## Remaining Risks
- Using generated constraints or Spring's default exception handler could change the accepted request set or error responses; design and tasks require compatibility coverage.
