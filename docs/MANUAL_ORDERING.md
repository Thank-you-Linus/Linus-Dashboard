# 📍 Manual Area & Floor Ordering

**Languages:** [English](#english) | [Français](#français)

---

## English

### Overview

Linus Dashboard shows your areas and floors in the order Home Assistant lists them. When you reorder them in Home Assistant, Linus follows your order.

### How to Use

#### Reorder in Home Assistant

1. Go to **Settings > Areas, labels & zones** in Home Assistant
2. Open the **⋮** menu next to a floor, or next to the list of areas if you have no floors, and select **"Reorder"**. On some versions, this menu is at the top right of the page and the option is called **"Reorder floors and areas"**
3. In the window that opens, **drag and drop** floors and areas by their handles
4. Select **"Save"**

Whether you have this option depends on your Home Assistant version. If you do not see it in either menu, Linus still follows the order in which Home Assistant lists your areas and floors.

#### Reload Linus Dashboard

Linus Dashboard reads the order when it loads: your changes appear the next time the dashboard is reloaded. Refresh the page in your browser. No additional configuration needed!

### Sorting Order

- **Areas** and **floors** both follow the Home Assistant order. Linus does not sort them by name or by floor level.
- Devices with no area are grouped in an unassigned area, and areas with no floor in an unassigned floor. Both always come last.

### Use Cases

#### Prioritize Frequently Used Areas
Put your living room, kitchen, and bedroom at the top.

#### Custom Floor Navigation
Have a basement, ground floor, and attic? Order them however makes sense for your home, regardless of their level.

#### Guest vs. Private Spaces
Organize areas by privacy level or access frequency.

#### Seasonal Adjustments
Reorder rooms based on seasonal use (e.g., move "Patio" higher in summer).

### Home Assistant Versions

Linus Dashboard applies the same rule on every Home Assistant version it supports (2025.5.0 or newer):

| Home Assistant | Area Order | Floor Order |
|----------------|------------|-------------|
| With the "Reorder" option | The order you saved | The order you saved |
| Without the "Reorder" option | The order Home Assistant lists them in | The order Home Assistant lists them in |

### Tips & Best Practices

#### Start with Your Most Used Spaces
Put the areas you access most frequently at the top of your navigation.

#### Group Related Areas
Place areas that are functionally related near each other (e.g., all bedrooms together).

#### Consider Mobile Navigation
Remember that your order affects how users navigate on mobile devices with limited screen space.

#### Test and Adjust
Reordering is easy! Experiment to find what works best for your household.

### Troubleshooting

#### Order Not Updating in Linus?
- Refresh your browser
- Check that you saved the order in Home Assistant settings
- Check that your Home Assistant version has the **"Reorder"** option

#### An Area or Floor Is Always Last?
This is the unassigned area or floor. Assign an area to your devices, and a floor to your areas, in Home Assistant.

---

## Français

### Aperçu

Linus Dashboard affiche vos pièces et vos étages dans l'ordre où Home Assistant les liste. Quand vous les réorganisez dans Home Assistant, Linus suit votre ordre.

### Comment utiliser

#### Réorganiser dans Home Assistant

1. Allez dans **Paramètres > Pièces, étiquettes et zones** dans Home Assistant
2. Ouvrez le menu **⋮** à côté d'un étage, ou à côté de la liste des pièces si vous n'avez pas d'étage, et sélectionnez **« Réorganiser »**. Sur certaines versions, ce menu est en haut à droite de la page et le nom de l'option mentionne aussi les étages et les pièces
3. Dans la fenêtre qui s'ouvre, **glissez-déposez** les étages et les pièces par leur poignée
4. Sélectionnez **« Enregistrer »**

La présence de cette option dépend de votre version de Home Assistant. Si vous ne la voyez dans aucun de ces menus, Linus suit quand même l'ordre dans lequel Home Assistant liste vos pièces et vos étages.

#### Recharger Linus Dashboard

Linus Dashboard lit l'ordre à son chargement : vos changements apparaissent au rechargement du tableau de bord. Rafraîchissez la page dans votre navigateur. Aucune configuration supplémentaire nécessaire !

### Ordre de tri

- Les **pièces** et les **étages** suivent l'ordre de Home Assistant. Linus ne les trie ni par nom ni par niveau d'étage.
- Les appareils sans pièce sont regroupés dans une pièce non assignée, et les pièces sans étage dans un étage non assigné. Les deux passent toujours en dernier.

### Cas d'usage

#### Prioriser les pièces fréquemment utilisées
Placez votre salon, cuisine et chambre en haut.

#### Navigation d'étages personnalisée
Vous avez un sous-sol, rez-de-chaussée et grenier ? Organisez-les comme bon vous semble, indépendamment de leur niveau.

#### Espaces invités vs. privés
Organisez les pièces par niveau de confidentialité ou fréquence d'accès.

#### Ajustements saisonniers
Réorganisez les pièces selon l'usage saisonnier (ex: montez "Terrasse" en été).

### Versions de Home Assistant

Linus Dashboard applique la même règle sur toutes les versions de Home Assistant prises en charge (2025.5.0 ou plus récente) :

| Home Assistant | Ordre des pièces | Ordre des étages |
|----------------|------------------|------------------|
| Avec l'option « Réorganiser » | L'ordre que vous avez enregistré | L'ordre que vous avez enregistré |
| Sans l'option « Réorganiser » | L'ordre dans lequel Home Assistant les liste | L'ordre dans lequel Home Assistant les liste |

### Conseils & Bonnes pratiques

#### Commencez par vos espaces les plus utilisés
Placez les pièces que vous consultez le plus fréquemment en haut de votre navigation.

#### Regroupez les pièces liées
Placez les pièces fonctionnellement liées ensemble (ex: toutes les chambres ensemble).

#### Pensez à la navigation mobile
Rappelez-vous que votre ordre affecte la navigation sur mobile avec un espace d'écran limité.

#### Testez et ajustez
La réorganisation est facile ! Expérimentez pour trouver ce qui fonctionne le mieux pour votre foyer.

### Dépannage

#### L'ordre ne se met pas à jour dans Linus ?
- Rafraîchissez votre navigateur
- Vérifiez que vous avez enregistré l'ordre dans les paramètres Home Assistant
- Vérifiez que votre version de Home Assistant propose l'option **« Réorganiser »**

#### Une pièce ou un étage reste toujours en dernier ?
C'est la pièce ou l'étage non assigné. Attribuez une pièce à vos appareils, et un étage à vos pièces, dans Home Assistant.
