"""Whether publishing needs people's sign-off: one switch, off.

Off (``REQUIRED = False``, from 2 December 2026): every computable measure
(``placeholder=False``, run, no blocking data limit) gets figures in the
final file, with no ``publish=True`` step. Every automated check still
blocks: the disclosure floors, the public data guards, the placeholder
checks and the final combine's need for each measure's run. The final
combine also refuses a gap over 10% against the official costings without a
reason and a cause (G3, ``pipeline.check_reconciled``). ``Measure.held``
leaves one measure out.

On (``True``): a measure is published only if its registry entry has
``publish=True`` and ``placeholder=False``, and ``validate_results``
refuses a measure marked published without it.

``reforms.signed_off`` is the one place that applies it; read it as
``sign_off.REQUIRED`` at call time so a test can switch it.
"""

REQUIRED = False
