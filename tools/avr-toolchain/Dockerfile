# SPDX-FileCopyrightText: 2026 CircuitRoom contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Build environment only. The project and its sources are never in the context.
FROM emscripten/emsdk:4.0.22@sha256:a08b927777707813e64af195db105f935bd554f5825606b2048031151a9635f5
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    build-essential bison flex file texinfo bzip2 xz-utils libgmp-dev libmpfr-dev libmpc-dev \
    && embuilder build zlib
WORKDIR /work
