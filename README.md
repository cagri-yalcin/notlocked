# NotLocked

[![tests](https://github.com/cagri-yalcin/notlocked/actions/workflows/tests.yml/badge.svg)](https://github.com/cagri-yalcin/notlocked/actions/workflows/tests.yml)

**`chmod 444` does not stop people from deleting your file.**

On Linux, the right to delete a file belongs to the folder it is in. Someone who cannot change a read-only file of root can still remove it and put another one in its place, if the folder lets them. NotLocked looks at the file and at every folder above it, and says who can read, change, delete or swap it, why, and which command stops it.

**[Try it in your browser](https://cagri-yalcin.github.io/notlocked/)**. Paste what `namei -l /path/to/file` prints. Nothing is sent anywhere.

![Folders drawn one in another; the red one lets a group write in it, so the read-only file inside can be deleted](docs/demo.png)

## On your server

You need Node.js 20 or newer. There is nothing else to install.

```console
$ npx github:cagri-yalcin/notlocked /srv/shop/config.php
/srv/shop/config.php  r--r--r--  root root

                                read    change  delete  swap
  deploy                        YES     no      YES     YES
      deploy owns the folder /srv/shop. Deleting asks for that right, and not for one on the file.
      stop it: chown root /srv/shop
  anyone in the group www-data  YES     no      YES     YES
      The folder /srv/shop lets the group www-data write in it. Deleting asks for that right, and not for one on the file.
      stop it: chmod +t /srv/shop
  anyone else                   YES     no      no      no
      No folder on the way lets anyone else write in it.

  root can do all of it.
```

It only looks. It opens nothing and changes nothing.

`--as www-data` asks for one user with all their groups. `--not change,delete,swap` makes the exit code 1 if they can, so a script can watch a file. `--from listing.txt` reads what `namei -l` printed on another machine.

## What the four words mean

| | What it takes |
|---|---|
| read, change | `r` or `w` on the file, and `x` on every folder on the way |
| delete | `w` and `x` on the folder the file is in. The file's own rights do not count |
| swap | the same on **any** folder on the way. A folder further down is renamed and a new one takes its name, with another file inside |
| `chmod` | not now, but after a `chmod` on something they own |

Three things that surprise people:

- The first class that fits decides. The owner of a `----r-----` file cannot read it, while the group can. The owner can change that with `chmod`.
- A link in a closed folder closes nothing. The file can still be reached by its real path, so that is what the tool looks at.
- In a folder with the sticky bit (`t`), such as `/tmp`, only the owner of a file, the owner of the folder and root can delete it. That is why `chmod +t` is often enough.

## How it is checked

`bench/engine.mjs` makes random folders, links, owners and rights. `bench/real.py` builds each of them on a real disk, takes the place of a made-up user and really opens, deletes and renames. The Linux kernel answers, and the tool has to say the same.

In the largest run that was 20,000 trees and 80,000 answers, with no difference. In 11,207 of the trees the user could swap the file. The commands that the tool printed were run in a real shell, and after them the user could not do it any more, in 11,207 of 11,207 cases.

Every push does it again with new trees.

## Limits

- It does not count ACLs. It says so when it sees the `+`. `getfacl` shows them.
- It does not know about SELinux, AppArmor, `chattr +i`, file systems mounted read-only, or a user who may use `sudo`.
- A mount point cannot be renamed, so a swap above it can be impossible where the tool says yes.
- In the browser, and without `--as`, an owner is taken to be only in the group of the same name. Add what `id NAME` prints to be exact.
- Someone who already has the file open keeps it.
- Checked on Linux with ext4. On macOS the command runs, but it is not measured. Windows works in another way.

## Before this

`chmod` calculators such as [permissionator](https://github.com/lissy93/permissionator) turn `444` into words, for the file alone. `namei -l` shows the whole path and leaves the thinking to you. This tool does the thinking.

The fonts are Instrument Sans and Azeret Mono (OFL).

## Türkçe özet

Linux'ta bir dosyayı silme izni dosyada değil, içinde bulunduğu klasördedir. `chmod 444` ile salt okunur yaptığınız, hatta root'a ait bir dosyayı, klasöre yazabilen biri silip yerine kendi dosyasını koyabilir. NotLocked dosyanın yolundaki bütün klasörlere bakar; kimin okuyabildiğini, değiştirebildiğini, silebildiğini veya yerine başkasını koyabildiğini, nedenini ve bunu durduran komutu gösterir. Sonuçlar gerçek Linux çekirdeğiyle 80.000 denemede karşılaştırıldı.

## Licence

MIT. Developed with Claude (AI) by İbrahim Çağrı Yalçın.
