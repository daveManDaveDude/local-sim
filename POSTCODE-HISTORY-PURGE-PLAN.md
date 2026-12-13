# Git history purge plan

This plan covers removing the private UK postcode from every reachable commit and any old binary distributions that contain it. It does not rewrite history by itself.

## Before rewriting history

1. Pause pushes and create a verified mirror backup outside the working checkout.
2. Inventory all branches, tags, notes, pull request refs, release assets and published site archives. Record which refs must remain after the rewrite.
3. Prepare a temporary redaction rules file outside the repository. Include the postcode with and without spacing, URL-encoded forms, case variants, and any known coordinate or URL forms that should also be removed. Do not commit this rules file or include its contents in logs.
4. Check text blobs and commit messages across all refs. Identify binary screenshots, compressed archives and map extracts separately; text replacement cannot safely scrub those formats.

## Rewrite a disposable mirror

1. Clone the repository as a mirror into a temporary location and confirm it contains the same branches and tags as the source.
2. Use `git filter-repo` with the external redaction rules to replace matching text in file contents and commit messages. Remove or rebuild historical ZIP, TAR, image and map-data blobs that contain the private value; do not rely on text replacement inside compressed or binary data.
3. Verify every branch and tag in the rewritten mirror. Search commit contents, messages, filenames and binary/archive inventories for the value and its variants. Confirm unrelated paths and history remain intact.
4. Review the rewritten diff and the list of changed commit IDs before publishing it.

## Publish and verify

1. Coordinate the rewrite with collaborators, then force-push all retained branches and tags from the reviewed mirror.
2. Ask collaborators to discard old clones and make fresh clones. Old clones can restore the removed history if pushed again.
3. Remove affected release assets, site archives and cached distributions from hosting services. Check forks or mirrors that the project controls.
4. After confirming the remote rewrite, expire local reflogs and run Git garbage collection in the rewritten mirror so unreachable old objects are removed there too.
5. Repeat the all-ref and binary/archive scans against the published repository and any controlled mirrors.

## Rollback boundary

Keep the verified mirror backup offline until the rewritten remote and fresh clones have been checked. The backup still contains the original history, so restrict access to it and delete it when it is no longer needed.
