# Releasing

The website and the container image are released separately.

- **The website** follows `main`: every commit that passes CI is deployed to
  GitHub Pages. There is nothing to do.
- **The container image** is published when a version tag is pushed.

## Publishing a version

1. Set the version in `package.json` (and `package-lock.json`, with
   `npm version <version> --no-git-tag-version`). The image tag in the
   deployment manifests follows it: run `npm run manifests:update`.
2. Update the version in the commands of `README.md` and `docs/deployment.md`.
3. Move the entries under _Unreleased_ in `CHANGELOG.md` to the new version.
4. Commit (`chore(release): 2.1.0`), open a pull request and merge it once CI
   is green.
5. Tag the merge commit and push the tag:

   ```sh
   git tag -s v2.1.0 -m "v2.1.0"
   git push origin v2.1.0
   ```

The [`Release` workflow](../.github/workflows/release.yml) then:

1. checks that the tag matches `package.json` and runs the full test suite;
2. builds the image for `linux/amd64` and `linux/arm64`, from scratch, and
   pushes it to GHCR with an SBOM and build provenance;
3. scans the pushed image and stops on a fixable high or critical
   vulnerability;
4. signs the image by digest with Sigstore, using the workflow's own identity;
5. creates the GitHub release, with the deployment manifests attached and the
   commands to verify the image.

## Versioning

[Semantic Versioning](https://semver.org/), read from the point of view of
someone using the tool: a change to the manifests generated for the same input
is at least a minor version, and a change that breaks existing share links or
stored projects is a major one.

## If a release goes wrong

Tags are not moved and images are not overwritten. Fix forward: publish a patch
version. A broken image can be removed from GHCR, and the release marked
accordingly, but its tag stays retired.
