#!/bin/bash
# Who signs Kosmos for macOS, in ONE place (#3643).
#
# Every tool that signs, notarises or checks the installer's signature reads these defaults from
# here: the app bundle's codesign (build-kosmos-bundle.sh), the installer .pkg and its notarisation
# (build-installer-pkg.sh), the cut's signing preflight (lib/cut-sign-preflight.sh), and the
# served-pkg signer check (verify-served.sh), and the runtime node's signer check when the cut signs it
# (lib/sign-node.sh, kosmos#11865: on by default for our own Developer ID since step 3; =0 turns it off). Before this file there were four hard-coded copies.
# One copy is NOT read from here: the app's Info.plist (install/setup.sh, NSUpdateSecurityPolicy, #2864)
# spells the team ID literally, because a plist cannot read this file. install.updatepolicy-2864.test.js
# fails when the two differ.
# Not covered: no check reads the served APP binaries' signing team (kosmos-artifact-check.sh accepts
# any Developer ID), so after a switch confirm the app with `codesign -dv` by hand.
#
# Switching teams (#3643, Kosmos Agent Manager, Inc.) is an edit HERE, plus the new team's certs in
# the cutting keychain and its App Store Connect API key (.p8) filed in the secrets map under the
# target named below. ios/Signing.xcconfig carries the iOS app's own Team ID (#4089, #6262); it moves
# with the iOS app, not with this file.
#
# This file is a hashed input of the installer .pkg (lib/pkg-inputs.sh): changing any VALUE line
# makes the next cut rebuild, sign and notarise the pkg (minutes; it needs the Installer identity and
# the notary key on the cut box). Whole-line comments and blank lines are not hashed, so editing
# these comments costs nothing. Keep comments on their own lines: a value line is hashed byte for
# byte, including an inline comment or a change of indentation.
#
# What a team switch changes for people who already have Kosmos: macOS privacy grants are keyed to
# the signer, so Files and Folders, Automation (Terminal) and Accessibility for the bundled tmux may
# each ask once more. Say so in that release's notes. Updates check the team twice: the installer's
# update_signer_ok (install/setup.sh, #6468) holds the app and its signed helpers to the installed
# copy's signing requirement, team included, and macOS may hold the app to the team its installed
# NSUpdateSecurityPolicy names (#2864). So a switch takes a release BEFORE it that both relaxes
# update_signer_ok (its RECOVERY note) and names both teams in the plist (install/setup.sh's policy,
# and the team lists install.updatepolicy-2864.test.js expects); then the switch. An install that
# skips that release still holds the old checks and the old plist. The installer's bundle
# identifier (com.stonesyndicate.kosmos.installer, in build-installer-pkg.sh) is not a signing value
# and is deliberately left alone: changing it changes installer receipts.
#
# At the BUILD call sites each value stays overridable by its existing environment variable:
# KOSMOS_CODESIGN_ID, KOSMOS_INSTALLER_CERT, KOSMOS_NOTARY_KEY_ID, KOSMOS_NOTARY_ISSUER.
# verify-served deliberately ignores KOSMOS_INSTALLER_CERT: it checks which team signed what users
# download.
KOSMOS_SIGN_TEAM_NAME="Stone Syndicate LLC"
KOSMOS_SIGN_TEAM_ID="864QZ69GF2"
KOSMOS_SIGN_APP_DEFAULT="Developer ID Application: $KOSMOS_SIGN_TEAM_NAME ($KOSMOS_SIGN_TEAM_ID)"
KOSMOS_SIGN_INSTALLER_DEFAULT="Developer ID Installer: $KOSMOS_SIGN_TEAM_NAME ($KOSMOS_SIGN_TEAM_ID)"
KOSMOS_NOTARY_KEY_ID_DEFAULT="43F2HU5BT8"
KOSMOS_NOTARY_ISSUER_DEFAULT="69a6de7f-a03e-47e3-e053-5b8c7c11a4d1"
# EDIT-ONLY (no environment override): the secrets-map target holding that key's .p8, which
# build-installer-pkg.sh and lib/notarize-binaries.sh (the app binaries, #5137) read for notarytool.
# A new team's key filed under a NEW target must be named here, or the new key id pairs with the
# old .p8.
KOSMOS_NOTARY_SECRET_TARGET="kosmos-notarize"
