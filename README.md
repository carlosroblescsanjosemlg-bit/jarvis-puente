# Puente de JARVIS

Sirve la web del iPhone y pasa mensajes entre ella y el PC. No guarda nada y no puede leer los mensajes: van cifrados de extremo a extremo con una clave que solo tienen el PC y el iPhone.

- `server.mjs`: el servidor. `publico/`: la web, compilada desde `interfaz/` en la carpeta de JARVIS (`npm run build:movil`); no se edita a mano.
- Necesita la variable de entorno `HUELLA_PC`, que da `python -m jarvis --puente <dirección>`. Es una huella, no la clave.
- El PC se identifica con su clave y le dice al puente qué iPhone puede entrar. Si el PC no está conectado, no entra nadie.
