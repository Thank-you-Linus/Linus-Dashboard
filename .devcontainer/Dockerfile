FROM mcr.microsoft.com/devcontainers/base:debian

SHELL ["/bin/bash", "-o", "pipefail", "-c"]

# Native libraries some Home Assistant integrations need at startup.
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        ffmpeg \
        libpcap-dev \
        libturbojpeg0 \
        libudev-dev \
        libyaml-dev \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /usr/local/bin/

USER vscode
RUN uv python install 3.14
