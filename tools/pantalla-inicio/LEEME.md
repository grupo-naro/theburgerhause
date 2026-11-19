# Pantalla al iniciar Windows

Hace que la PC de la TV, apenas prende y entra a Windows, abra **Chrome a pantalla completa** en la Pantalla
(`https://theburgerhouse828.com.ar/pantalla`). Se sale de pantalla completa con **F11**.

## Instalar (una vez por PC)

1. Instalá **Google Chrome** si no está.
2. Copiá esta carpeta (`pantalla-inicio`) a la PC, por ejemplo a `C:\Instalador\pantalla-inicio`.
3. Abrí **PowerShell** (no hace falta como Administrador), entrá a la carpeta y corré:

   ```powershell
   cd C:\Instalador\pantalla-inicio
   powershell -NoProfile -ExecutionPolicy Bypass -File .\instalar.ps1
   ```

4. Se abre la Pantalla: **iniciá sesión con el usuario cocina**. La sesión queda guardada (dura hasta 400 días).
5. Reiniciá la PC para comprobar que abre sola.

Queda también un acceso **"Pantalla Burger House"** en el Escritorio, para reabrirla si alguien la cierra.

Otra dirección (por ejemplo una prueba): agregá `-Url https://.../pantalla` al comando de instalación.

## Que Windows entre solo (sin pedir contraseña)

Para que la Pantalla aparezca sin que nadie toque la PC, Windows tiene que iniciar sesión solo:

1. Tecla Windows + R → escribí `netplwiz` → Enter.
2. Destildá **"Los usuarios deben escribir su nombre y contraseña para usar el equipo"** → Aceptar → poné la
   contraseña del usuario.
   - Si esa casilla no aparece: Configuración → Cuentas → Opciones de inicio de sesión → desactivá
     **"Para mejorar la seguridad, permitir solo el inicio de sesión de Windows Hello…"** y volvé a abrir `netplwiz`.

Usá un usuario de Windows dedicado a la TV, sin datos personales.

## Que la PC prenda sola al volver la luz

Es una opción de la BIOS (suele llamarse "Restore on AC Power Loss" o "After Power Failure" → **Power On**). Depende
del modelo de la PC.

## Sacarlo

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\desinstalar.ps1
```

Con `-BorrarSesion` también borra la sesión guardada del usuario cocina (cerrá antes esa ventana de Chrome).

## Si algo falla

- **No abre nada al prender:** abrí el acceso del Escritorio. Si tampoco, corré `instalar.ps1` de nuevo.
- **Pide iniciar sesión cada vez:** la sesión se borró o se cerró desde el sistema; iniciá sesión de nuevo con cocina.
- **"No se encontró Google Chrome":** instalá Chrome y repetí la instalación.
