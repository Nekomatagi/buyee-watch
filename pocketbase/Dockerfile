FROM alpine:3.22

# PocketBase moved its downloads off GitHub in Nov 2026; this is the link on pocketbase.io/docs.
ARG PB_VERSION=0.43.0
ARG TARGETARCH
RUN apk add --no-cache ca-certificates unzip wget \
 && wget -q "https://ganigeorgiev.com/meta/pocketbase/pocketbase/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_${TARGETARCH}.zip" -O /tmp/pb.zip \
 && unzip /tmp/pb.zip -d /pb \
 && rm /tmp/pb.zip

COPY entrypoint.sh /entrypoint.sh
EXPOSE 8090
ENTRYPOINT ["/bin/sh", "/entrypoint.sh"]
