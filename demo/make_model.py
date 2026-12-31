#!/usr/bin/env python3
# Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
# Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
"""Make the 3D model of the demonstration, with FreeCAD.

The result, `valve.FCStd`, is committed: the machine that checks the project has no FreeCAD. Run
this script again only to change the model:

    OUT=demo/models/valve.FCStd QT_QPA_PLATFORM=offscreen freecad demo/make_model.py

FreeCAD must have its window, even hidden: without it, the file would have no colours. The model
is invented, and holds one case of each thing that the viewer must place by itself.
"""

import os

import FreeCAD
import Part

DOCUMENT = FreeCAD.newDocument("valve")


def add(name, shape, color, position=(0, 0, 0)):
    """Add a part with its colour, and return it."""
    part = DOCUMENT.addObject("Part::Feature", name)
    part.Shape = shape
    part.Placement.Base = FreeCAD.Vector(*position)
    part.ViewObject.ShapeColor = color
    return part


def main():
    """Build the model and save it where the variable OUT says."""
    vector = FreeCAD.Vector
    # A flange with a hole: a curved face, and edges that are not straight.
    flange = Part.makeCylinder(30, 6).cut(Part.makeCylinder(10, 6))
    for x, y in ((22, 0), (-22, 0), (0, 22), (0, -22)):
        flange = flange.cut(Part.makeCylinder(2.5, 6, vector(x, y, 0)))
    lower = add("Flange", flange, (0.55, 0.6, 0.65))
    # The same part a second time, turned over. It has its own place, which the link ignores.
    lower.Placement = FreeCAD.Placement(vector(0, 0, 0), FreeCAD.Rotation(vector(0, 0, 1), 45))
    upper = DOCUMENT.addObject("App::Link", "UpperFlange")
    upper.LinkedObject = lower
    upper.Placement = FreeCAD.Placement(vector(0, 0, 60), FreeCAD.Rotation(vector(1, 0, 0), 180))

    # A transparent part, inside a group that is itself moved.
    tube = Part.makeCylinder(14, 48).cut(Part.makeCylinder(10, 48))
    glass = add("Tube", tube, (0.3, 0.6, 0.9))
    glass.ViewObject.Transparency = 60
    group = DOCUMENT.addObject("App::Part", "Body")
    group.addObject(glass)
    group.Placement.Base = vector(0, 0, 6)

    # Four screws from a single one: a link with several places.
    screw = Part.makeCylinder(2.4, 72, vector(0, 0, -6)).fuse(Part.makeCylinder(4, 3, vector(0, 0, 66)))
    master = add("ScrewM5", screw, (0.85, 0.75, 0.35))
    # Hidden and used elsewhere: the reader must not see it alone in the middle.
    master.Visibility = False
    screws = DOCUMENT.addObject("App::Link", "Screws")
    screws.LinkedObject = master
    screws.ElementCount = 4
    half = 22 * 2**-0.5
    screws.PlacementList = [
        FreeCAD.Placement(vector(x, y, 0), FreeCAD.Rotation()) for x in (half, -half) for y in (half, -half)
    ]

    # One colour per face.
    label = add("Label", Part.makeBox(20, 2, 10), (1.0, 1.0, 1.0), (-10, -17, 25))
    label.ViewObject.DiffuseColor = [(0.1, 0.45, 0.25)] * 2 + [(0.9, 0.3, 0.1)] * 2 + [(1.0, 1.0, 1.0)] * 2
    # Hidden by the author, but not used: the reader can ask to see it.
    tool = add("AssemblyTool", Part.makeBox(80, 80, 5), (0.5, 0.5, 0.5), (-40, -40, -15))
    tool.Visibility = False

    names = {
        lower: "Lower flange", upper: "Upper flange", glass: "Glass tube", group: "Valve body",
        screws: "Tie rods", master: "Screw M5x72", label: "Name plate", tool: "Assembly tool",
    }
    for item, text in names.items():
        item.Label = text
    DOCUMENT.recompute()
    DOCUMENT.saveAs(os.environ["OUT"])
    # The tests compare these numbers with those of the viewer.
    for item in (lower, upper, screws):
        print(item.Name, Part.getShape(item).BoundBox, flush=True)
    print("group", Part.getShape(group).BoundBox, flush=True)


main()
# The hidden window would wait for a user for ever.
os._exit(0)
