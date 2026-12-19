#!/bin/sh
# Startup message with the two links people need. HOST_LAN_IP comes from
# ./questbee start (or .env); the container can't see the computer's address.
echo ""
echo "  Questbee is ready"
echo "  This computer:    http://localhost:3000"
if [ -n "$HOST_LAN_IP" ]; then
  echo "  On your network:  http://$HOST_LAN_IP:3000   (phones, tablets, other computers)"
else
  echo "  On your network:  set HOST_LAN_IP in .env (see: hostname -I), or start with ./questbee start"
fi
echo "  API docs:         http://localhost:8000/docs"
echo ""
exec node server.js
