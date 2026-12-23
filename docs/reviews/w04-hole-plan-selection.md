# A failed course change leaves Delete targeting the previous hole

On main `12eb93c`, a synthetic player opened a saved plan for Keperra hole 10 in Settings, then chose Virginia. A simulated HTTP 503 produced the course-map error with Delete still available. Tapping it deleted the Keperra document. Direct readback from the local demo Firestore emulator returned `null` on both the first phone run and the retry.

Two unit cases cover related selection changes. A late course response appended Keperra's holes to another course's list. A late hole-1 response replaced the note and erased the drawn line for hole 2. Both cases failed on main.

The fix clears the old target, drawing and controls at selection time. Only the current selection can populate the editor. The phone regression checks the original document survives the failed switch and can still be deleted after explicitly reselecting Keperra. The existing draw, save and use-plan journey also passes.
