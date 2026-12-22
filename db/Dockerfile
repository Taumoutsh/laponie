# PostgreSQL de Laponie : image officielle, sans ses failles connues.
# Rester en version 18 : une autre version majeure ne lit pas les données existantes (voir README).
FROM postgres:18-alpine

# - correctifs d'Alpine parus depuis la publication de l'image (busybox…) ;
# - gosu, compilé avec une vieille version de Go, remplacé par su-exec : même rôle (démarrer
#   en root puis passer à l'utilisateur postgres) et même syntaxe, appelé par l'entrypoint officiel.
RUN apk upgrade --no-cache \
 && apk add --no-cache su-exec \
 && rm /usr/local/bin/gosu \
 && ln -s /sbin/su-exec /usr/bin/gosu
